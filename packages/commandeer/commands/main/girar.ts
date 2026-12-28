import { Command, Subcommand, Page } from '@girae/common/commands'
import { CardsDB } from '@girae/database/cards'
import { UsersDB } from '@girae/database/users'
import { DISCOTECA_CATEGORY_ID, DRAW_TIMEOUT_SECONDS } from '@girae/database/constants'
import { EventsDB } from '@girae/database/events'
import { EconomyDB } from '@girae/database/economy'
import { SettingsDB } from '@girae/database/settings'
import { GachaLogic } from '@girae/database/gacha'
import { DBOS } from '@dbos-inc/dbos-sdk'
import { reply, buildInteractiveButtons } from '@girae/common/dbos/messaging'
import type { IncomingCommand } from '@girae/common/commands/types'
import { escapeMarkdown } from '@girae/common/utilities/markdown'
import { mention } from '@girae/common/utilities/mention'
import { outOfDrawsMessage } from '../../services/gacha/outOfDraws'
import { claimGirar, getGirarActive, updateGirarStep, releaseGirar } from '../../services/gacha/girarClaim'
import { completionLines, sendBulkDraws, bulkDrawPage } from '../../services/gacha/bulkDrawSummary'
import { wantedLine } from '../../services/cards/wanted'
import { runDiscotecaDraw } from '../../services/gacha/discotecaDraw'
import { emitCardsNew } from '../../loaders/hooks'
import { fill } from '@girae/i18n'
import { repliesIn } from '@girae/common/replies'
import { commandText, subText } from '../../services/commandText'

export default class GirarCommand extends Command {
  static override info = {
    name: 'girar',
    ...commandText('girar'),
    aliases: ['rodar', 'rechear', 'carimbar', 'draw', 'gi', 'mirar', 'sentar', 'gozar', 'eliana', 'micar', 'imicae'],
    useWorkflow: true
  }

  static CATEGORY_SELECTED_EVENT = 'categorySelected'
  static SUBCATEGORY_SELECTED_EVENT = 'subcategorySelected'
  static NUMBER_EMOJIS = ['1️⃣', '2️⃣', '3️⃣', '4️⃣', '5️⃣', '6️⃣', '7️⃣', '8️⃣', '9️⃣', '🔟']

  @DBOS.workflow()
  static override async execute(ctx: IncomingCommand) {
    const say = repliesIn(ctx.locale);
    const { t } = say;
    const authorId = ctx.message.author.id;
    const chatId = ctx.message.chat.id;

    let claimed = await claimGirar(authorId, chatId, { workflowID: ctx.workflowIDToBeAssigned, kind: 'interactive' });
    if (!claimed) {
      const existing = await getGirarActive(authorId, chatId);
      if (existing?.kind === 'batch') {
        await reply(ctx, t.girar.alreadyBatch);
        return;
      }
      if (existing?.step) {
        await reply(ctx, { content: existing.step.content, photoUrl: existing.step.photoUrl, buttonRows: existing.step.buttons });
        return;
      }
      // existing is null: claim expired between our failed SET and this GET - retry once before giving up.
      claimed = await claimGirar(authorId, chatId, { workflowID: ctx.workflowIDToBeAssigned, kind: 'interactive' });
      if (!claimed) return;
    }

    const user = await UsersDB.getUserByPlatformAccount(ctx.message.platform, ctx.message.author.id);
    if (!user) {
      await releaseGirar(authorId, chatId, ctx.workflowIDToBeAssigned);
      return;
    }

    if (user.usedDraws >= user.maxDraws) {
      await reply(ctx, outOfDrawsMessage(say, user));
      await releaseGirar(authorId, chatId, ctx.workflowIDToBeAssigned);
      return;
    }

    try {
      const events = await EventsDB.getActive()
      const categories = (await CardsDB.getCategories())
        .filter(c => !c.isHidden && !c.eventStartsAt)
        .sort((a, b) => a.id - b.id)
      const remainingDraws = user.maxDraws - user.usedDraws
      const discotecaEnabled = await SettingsDB.isDiscotecaEnabled()
      const categoryOptions = [
        ...[...events, ...categories].map(c => ({ title: `${c.emoji} ${c.name}`, data: c.id })),
        ...(discotecaEnabled ? [{ title: '💽 Discoteca', data: DISCOTECA_CATEGORY_ID }] : []),
      ]
      const categoryRows = [...events.map(() => 1), ...Array(Math.ceil(categories.length / 2)).fill(2), ...(discotecaEnabled ? [1] : [])]
      const categoryContent = fill(t.girar.welcome, {
        name: mention(ctx.message.platform, ctx.message.author.id, ctx.message.author.name),
        left: remainingDraws,
        max: user.maxDraws,
        events: events.length === 0 ? '' : `\n\n${events.map(e =>
          fill(t.girar.event.until, { emoji: e.emoji, name: escapeMarkdown(e.name), day: say.day(e.eventEndsAt), time: say.time(e.eventEndsAt) })).join('\n')}`,
      })
      const photoUrl = events.find(e => e.drawImageUrl)?.drawImageUrl ?? undefined

      await reply(ctx, {
        content: categoryContent,
        photoUrl,
        eventName: GirarCommand.CATEGORY_SELECTED_EVENT,
        restricted: 'author',
        options: categoryOptions,
        rows: categoryRows,
      })
      await updateGirarStep(authorId, chatId, ctx.workflowIDToBeAssigned, {
        content: categoryContent,
        photoUrl,
        buttons: buildInteractiveButtons(ctx.workflowIDToBeAssigned, GirarCommand.CATEGORY_SELECTED_EVENT, categoryOptions, categoryRows),
      })

      const categorySelection = await DBOS.recv<{ value: number, messageId?: string }>(GirarCommand.CATEGORY_SELECTED_EVENT, DRAW_TIMEOUT_SECONDS)
      if (!categorySelection?.value) {
        await reply(ctx, t.girar.expired)
        return
      }
      const categoryId = categorySelection.value
      let messageId = categorySelection.messageId

      if (categoryId === DISCOTECA_CATEGORY_ID) {
        await runDiscotecaDraw(ctx, user, authorId, chatId, messageId)
        return
      }

      const category = await CardsDB.getCategory(categoryId);
      if (!category) return;

      const rolled = await GachaLogic.rollOptions(categoryId, user.luckModifier, user);
      if (rolled?.state === 'over') {
        await reply(ctx, { content: fill(t.girar.event.over, { emoji: rolled.emoji, name: escapeMarkdown(rolled.name) }), editMessageId: messageId });
        return;
      }
      const missed = rolled?.missed;
      const selectedSubcategories = rolled?.options ?? [];

      if (selectedSubcategories.length === 0) {
        await reply(ctx, t.girar.noCollections);
        return;
      }

      // spent before the options are shown, so an expired prompt can't be used to reroll
      if (!(await UsersDB.consumeDraw(user.id))) {
        await reply(ctx, outOfDrawsMessage(say, user))
        return
      }

      const subcategoryList = selectedSubcategories
        .map((c, i) => `${GirarCommand.NUMBER_EMOJIS[i] ?? `${i + 1}.`} — ${missed ? `${c.emoji} ` : ''}**${escapeMarkdown(c.name)}**`)
        .join('\n')

      const subcategoryOptions = selectedSubcategories.map((c, i) => ({ title: GirarCommand.NUMBER_EMOJIS[i] ?? `${i + 1}.`, data: c.id }))
      const subcategoryRows = Array(Math.ceil(selectedSubcategories.length / 2)).fill(2)
      const subcategoryContent = `${missed ? t.girar.event.missed : fill(t.girar.pickCollection, { category: escapeMarkdown(category.name) })}\n\n${subcategoryList}`

      await reply(ctx, {
        content: subcategoryContent,
        eventName: GirarCommand.SUBCATEGORY_SELECTED_EVENT,
        restricted: 'author',
        options: subcategoryOptions,
        rows: subcategoryRows,
        editMessageId: messageId,
      })
      await updateGirarStep(authorId, chatId, ctx.workflowIDToBeAssigned, {
        content: subcategoryContent,
        buttons: buildInteractiveButtons(ctx.workflowIDToBeAssigned, GirarCommand.SUBCATEGORY_SELECTED_EVENT, subcategoryOptions, subcategoryRows),
      })

      const subcategorySelection = await DBOS.recv<{ value: number, messageId?: string }>(GirarCommand.SUBCATEGORY_SELECTED_EVENT, DRAW_TIMEOUT_SECONDS)
      if (!subcategorySelection?.value) {
        await reply(ctx, t.girar.expired)
        return
      }
      const subcategoryId = subcategorySelection.value
      const chosen = selectedSubcategories.find(s => s.id === subcategoryId)!
      messageId = subcategorySelection.messageId ?? messageId

      const cardPool = await GachaLogic.getCardsForDraw(subcategoryId);
      const drawnCard = GachaLogic.selectCard(cardPool, user.luckModifier, user);

      if (!drawnCard) {
        await reply(ctx, t.girar.noCards);
        return;
      }

      // addCardDrawHistory/getCardWithDetails/getSecondarySubcategoryNames don't depend on the inflation rate or on each other - run alongside the addUserCard chain instead of after it.
      const [userCard, , cardDetails, tags] = await Promise.all([
        EconomyDB.getIncomeInflationRate().then(rate => CardsDB.addUserCard(user.id, drawnCard.id, rate)),
        CardsDB.addCardDrawHistory(user.id, drawnCard.id, chosen.categoryId, subcategoryId),
        CardsDB.getCardWithDetails(drawnCard.id),
        CardsDB.getSecondarySubcategoryNames(drawnCard.id),
      ]);

      const subcategoryName = cardDetails?.subcategoryName ?? t.girar.unknownCollection;
      const count = userCard?.count ?? 1;
      const subcategoryNames = [subcategoryName, ...tags].map(escapeMarkdown).join(' / ');
      const extra = [completionLines(say, userCard?.completedSubcategories ?? []), await wantedLine(say, user.id, [drawnCard])].filter(Boolean).join('\n\n');

      const text = `${t.girar.won}

${drawnCard.rarityEmoji} \`${drawnCard.id}\`. **${escapeMarkdown(drawnCard.name)}**
${chosen.emoji} _${subcategoryNames}_

👾 \`${user.id}\`. ${mention(ctx.message.platform, ctx.message.author.id, ctx.message.author.name)} (\`${count}x\`)${extra ? `\n\n${extra}` : ''}`;

      await reply(ctx, {
        content: text,
        photoUrl: drawnCard.imageUrl ?? 'https://placehold.co/600x400/png',
        editMessageId: messageId,
      });

      await emitCardsNew(user.id, authorId, ctx.message.author.name, ctx.message.platform, [
        { cardId: drawnCard.id, previousCount: userCard?.previousCount ?? 0, newCount: userCard?.count ?? 1, completedSubcategories: userCard?.completedSubcategories },
      ]);
    } finally {
      await releaseGirar(authorId, chatId, ctx.workflowIDToBeAssigned);
    }
  }

  @Subcommand({ name: '*', description: subText('girar', '*') })
  static async all(ctx: IncomingCommand) {
    const say = repliesIn(ctx.locale);
    const { t } = say;
    const authorId = ctx.message.author.id;
    const chatId = ctx.message.chat.id;
    const user = await UsersDB.getUserByPlatformAccount(ctx.message.platform, authorId);
    if (!user) return;

    if (user.usedDraws >= user.maxDraws) {
      await reply(ctx, outOfDrawsMessage(say, user));
      return;
    }

    const claimed = await claimGirar(authorId, chatId, { workflowID: ctx.workflowIDToBeAssigned, kind: 'batch' });
    if (!claimed) {
      await reply(ctx, t.common.alreadyDrawing);
      return;
    }

    try {
      const drawCount = user.maxDraws - user.usedDraws;
      const categories = (await CardsDB.getCategories()).filter(c => !c.isHidden && !c.eventStartsAt);
      if (categories.length === 0) {
        await reply(ctx, t.girar.noCategories);
        return;
      }

      const categoryOrder = Array.from({ length: drawCount }, () => categories[Math.floor(Math.random() * categories.length)]!.id);
      const incomeInflationRate = await EconomyDB.getIncomeInflationRate();
      const result = await GachaLogic.runBulkDraws(user.id, categoryOrder, user.luckModifier, incomeInflationRate);
      await sendBulkDraws(ctx, 'girarall', user.id, result, { splitFavorites: false });
    } finally {
      await releaseGirar(authorId, chatId, ctx.workflowIDToBeAssigned);
    }
  }

  @Page({ name: 'girarall', restricted: true })
  static async girarAllPage(runId: string, page: number) {
    return bulkDrawPage(runId, page);
  }
}
