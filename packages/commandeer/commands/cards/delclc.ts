import { Command, CommandArgument, CommandArgumentType } from '@girae/common/commands'
import { DBOS } from '@dbos-inc/dbos-sdk'
import { CardsDB } from '@girae/database/cards'
import { UsersDB } from '@girae/database/users'
import { EconomyDB } from '@girae/database/economy'
import { calculateCardDiscardReward } from '@girae/database/constants'
import { reply } from '@girae/common/dbos/messaging'
import { askAuthor } from '../../services/prompts'
import { cardLabel, copies } from '../../services/labels'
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
    const list = capLines(owned.map(c => `${cardLabel(c)}${copies(c.ownedCount)}`), undefined, ctx.locale)

    const { yes, messageId } = await askAuthor(ctx, CONFIRM_EVENT, {
      content: `${fill(pick(t.discard.askCollection, totalQty), { name: escapeMarkdown(args.subcategory.name), count: totalQty })}\n\n${list}\n\n${fill(t.discard.reward, { coins: num(estimatedTotal) })}`,
    })
    if (!yes) {
      await reply(ctx, { content: t.discard.cancelled, editMessageId: messageId })
      return
    }

    const result = await CardsDB.discardUserCards(user.id, cardIds)
    if (!result.ok) {
      await reply(ctx, {
        content: fill(t.discard.changed, { id: result.cardId }),
        editMessageId: messageId,
      })
      return
    }

    await reply(ctx, {
      content: fill(pick(t.discard.collectionDone, totalQty), { name: escapeMarkdown(args.subcategory.name), count: totalQty, coins: num(result.totalCoinsAwarded) }),
      editMessageId: messageId,
    })
  }
}
