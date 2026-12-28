import { Command, Page } from '@girae/common/commands'
import { reply } from '@girae/common/dbos/messaging'
import { CardsDB } from '@girae/database/cards'
import { DISCOTECA_CATEGORY_ID } from '@girae/database/constants'
import { DiscotecaDB } from '@girae/database/discoteca'
import { SettingsDB } from '@girae/database/settings'
import { normalizeText } from '@girae/common/utilities/normalizeText'
import { UsersDB } from '@girae/database/users'
import { EconomyDB } from '@girae/database/economy'
import { GachaLogic } from '@girae/database/gacha'
import type { IncomingCommand } from '@girae/common/commands/types'
import { EMOJI } from '../../constants'
import { outOfDrawsMessage } from '../../services/gacha/outOfDraws'
import { claimGirar, releaseGirar } from '../../services/gacha/girarClaim'
import { sendBulkDraws, bulkDrawPage } from '../../services/gacha/bulkDrawSummary'
import { resolveCategoryByIdOrName } from '../../services/commandArguments'
import { repliesIn } from '@girae/common/replies'
import { fill } from '@girae/i18n'
import { escapeMarkdown } from '@girae/common/utilities/markdown'
import { eventState } from '@girae/database/eventRules'
import { replyUsage, commandText } from '../../services/commandText'

export function parseQuantity(raw: string | undefined, remaining: number): number | null {
  if (!raw) return null
  const normalized = raw.toLowerCase()
  if (normalized === '*' || normalized === 'all' || normalized === 'tudo') return remaining
  const n = parseInt(raw, 10)
  return (isNaN(n) || n <= 0) ? null : n
}

const DISCOTECA_WORDS: [RegExp, ('album' | 'single')[]][] = [
  [/^disco(teca)?$/, ['album', 'single']],
  [/^(album|albuns|albums)$/, ['album']],
  [/^singles?$/, ['single']],
]

// '/girarauto 10 albuns': the discoteca isn't in the categories table, so its names are here
export const discotecaTypes = (filter: string) => DISCOTECA_WORDS.find(([word]) => word.test(normalizeText(filter)))?.[1]

const isOver = (category: Parameters<typeof eventState>[0]) => !['active', undefined].includes(eventState(category))

export default class GirarAutoCommand extends Command {
  static override info = {
    name: 'girarauto',
    ...commandText('girarauto'),
  }

  static override async execute(ctx: IncomingCommand) {
    const say = repliesIn(ctx.locale);
    const { t } = say;
    const authorId = ctx.message.author.id;
    const chatId = ctx.message.chat.id;
    const user = await UsersDB.getUserByPlatformAccount(ctx.message.platform, authorId);
    if (!user) return;

    const remaining = user.maxDraws - user.usedDraws;
    if (remaining <= 0) {
      await reply(ctx, outOfDrawsMessage(say, user));
      return;
    }

    const requested = parseQuantity(ctx.args[0], remaining);
    if (requested === null) {
      await replyUsage(ctx, GirarAutoCommand.info);
      return;
    }
    const drawCount = Math.min(requested, remaining);

    const [goals, favoriteGenres, discotecaEnabled] = await Promise.all([
      CardsDB.getGoalSubcategoryIdsForUser(user.id),
      DiscotecaDB.getGoalIds(user.id),
      SettingsDB.isDiscotecaEnabled(),
    ]);

    const filter = ctx.args.slice(1).join(' ').trim();
    const onlyTypes = discotecaTypes(filter);
    let categoryIds: number[];
    if (onlyTypes) {
      if (!discotecaEnabled) {
        await reply(ctx, t.girar.categoryUnavailable);
        return;
      }
      categoryIds = [DISCOTECA_CATEGORY_ID];
    } else if (filter) {
      // Focus mode: draw only within this category; no favorites needed, but still prioritized if present.
      const outcome = await resolveCategoryByIdOrName(filter, ctx.locale);
      if (!outcome.ok) {
        await (outcome.message ? reply(ctx, outcome.message) : replyUsage(ctx, GirarAutoCommand.info));
        return;
      }
      const category = outcome.value as Awaited<ReturnType<typeof CardsDB.getCategories>>[number];
      if (category.isHidden) {
        await reply(ctx, t.girar.categoryUnavailable);
        return;
      }
      if (isOver(category)) {
        await reply(ctx, fill(t.girar.event.overBatch, { emoji: category.emoji, name: escapeMarkdown(category.name) }));
        return;
      }
      categoryIds = [category.id];
    } else {
      const hidden = new Set((await CardsDB.getCategories()).filter(c => c.isHidden || isOver(c)).map(c => c.id));
      categoryIds = [...new Set(goals.map(g => g.categoryId))].filter(id => !hidden.has(id));
      if (discotecaEnabled && favoriteGenres.length > 0) categoryIds.push(DISCOTECA_CATEGORY_ID);
      if (categoryIds.length === 0) {
        await reply(ctx, `${goals.length + favoriteGenres.length > 0 ? t.girar.favoritesUnavailable : t.girar.noFavorites} ${EMOJI.goal}`);
        return;
      }
    }

    const categoryOrder = Array.from({ length: drawCount }, (_, i) => categoryIds[i % categoryIds.length]!);

    const claimed = await claimGirar(authorId, chatId, { workflowID: ctx.workflowIDToBeAssigned, kind: 'batch' });
    if (!claimed) {
      await reply(ctx, t.common.alreadyDrawing);
      return;
    }

    try {
      const incomeInflationRate = await EconomyDB.getIncomeInflationRate();
      const result = await GachaLogic.runBulkDraws(user.id, categoryOrder, user.luckModifier, incomeInflationRate, new Set(goals.map(g => g.subcategoryId)), {
        types: onlyTypes ?? ['album', 'single'],
        favoriteIds: new Set(favoriteGenres),
      });
      await sendBulkDraws(ctx, 'girarauto', user.id, result, { splitFavorites: true });
    } finally {
      await releaseGirar(authorId, chatId, ctx.workflowIDToBeAssigned);
    }
  }

  @Page({ name: 'girarauto', restricted: true })
  static async girarautoPage(runId: string, page: number) {
    return bulkDrawPage(runId, page);
  }
}
