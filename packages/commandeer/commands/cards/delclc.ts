import { Command, CommandArgument, CommandArgumentType } from '@girae/common/commands'
import { DBOS } from '@dbos-inc/dbos-sdk'
import { CardsDB } from '@girae/database/cards'
import { UsersDB } from '@girae/database/users'
import { EconomyDB } from '@girae/database/economy'
import { calculateCardDiscardReward } from '@girae/database/constants'
import { reply, recvPrompt } from '@girae/common/dbos/messaging'
import type { IncomingCommand } from '@girae/common/commands/types'
import { escapeMarkdown } from '@girae/common/utilities/markdown'
import { capLines } from '@girae/common/utilities/capLines'
import { fill } from '@girae/i18n'
import { repliesIn } from '@girae/common/replies'
import { commandText } from '../../services/commandText'

const CONFIRM_EVENT = 'delclc:confirm'

export default class DelClcCommand extends Command {
  static override info = {
    name: 'delclc',
    ...commandText('delclc'),
    aliases: ['delcolecao', 'descartarclc'],
    useWorkflow: true,
  }

  @DBOS.workflow()
  @CommandArgument([{ name: 'subcategory', type: CommandArgumentType.SUBCATEGORY }])
  static override async execute(ctx: IncomingCommand, args: { subcategory: NonNullable<Awaited<ReturnType<typeof CardsDB.getSubcategory>>> }) {
    const { t, num, pick } = repliesIn(ctx.locale)
    const user = await UsersDB.getUserByPlatformAccount(ctx.message.platform, ctx.message.author.id)
    if (!user) return

    const subcategoryCards = await CardsDB.getCardsInSubcategoryForUser(args.subcategory.id, user.id)
    const owned = subcategoryCards.filter(c => c.ownedCount > 0)
    if (owned.length === 0) {
      await reply(ctx, fill(t.discard.emptyCollection, { name: escapeMarkdown(args.subcategory.name) }))
      return
    }

    const cardIds = owned.flatMap(c => Array(c.ownedCount).fill(c.id))
    const totalQty = owned.reduce((sum, c) => sum + c.ownedCount, 0)

    const incomeInflationRate = await EconomyDB.getIncomeInflationRate()
    const estimatedTotal = owned.reduce((sum, c) => sum + calculateCardDiscardReward(c.rarityName, c.ownedCount, incomeInflationRate), 0)
    const list = capLines(owned.map(c => {
      const qtySuffix = c.ownedCount > 1 ? ` (\`${c.ownedCount}x\`)` : ''
      return `${c.rarityEmoji} \`${c.id}\`. **${escapeMarkdown(c.name)}**${qtySuffix}`
    }), undefined, ctx.locale)

    const messageId = await reply(ctx, {
      content: `${fill(pick(t.discard.askCollection, totalQty), { name: escapeMarkdown(args.subcategory.name), count: totalQty })}\n\n${list}\n\n${fill(t.discard.reward, { coins: num(estimatedTotal) })}`,
      eventName: CONFIRM_EVENT,
      restricted: 'author',
      options: [{ title: t.common.confirm, data: true }, { title: t.common.cancel, data: false }],
    })

    const selection = await recvPrompt<{ value: boolean, messageId?: string }>(CONFIRM_EVENT)
    const confirmedMessageId = selection?.messageId ?? messageId

    if (!selection?.value) {
      if (confirmedMessageId) await reply(ctx, { content: t.discard.cancelled, editMessageId: confirmedMessageId })
      return
    }

    const result = await CardsDB.discardUserCards(user.id, cardIds)
    if (!result.ok) {
      await reply(ctx, {
        content: fill(t.discard.changed, { id: result.cardId }),
        editMessageId: confirmedMessageId,
      })
      return
    }

    await reply(ctx, {
      content: fill(pick(t.discard.collectionDone, totalQty), { name: escapeMarkdown(args.subcategory.name), count: totalQty, coins: num(result.totalCoinsAwarded) }),
      editMessageId: confirmedMessageId,
    })
  }
}
