import { Command, CommandArgument, CommandArgumentType } from '@girae/common/commands'
import { DBOS } from '@dbos-inc/dbos-sdk'
import { CardsDB } from '@girae/database/cards'
import { UsersDB } from '@girae/database/users'
import { EconomyDB } from '@girae/database/economy'
import { calculateCardDiscardReward } from '@girae/database/constants'
import { reply, recvPrompt } from '@girae/common/dbos/messaging'
import { MAX_IDS, tooManyIds, parseIdQuantities, splitByOwned } from '../../services/commandArguments'
import type { IncomingCommand } from '@girae/common/commands/types'
import { escapeMarkdown } from '@girae/common/utilities/markdown'
import { fill } from '@girae/i18n'
import { repliesIn } from '@girae/common/replies'
import { commandText } from '../../services/commandText'

const CONFIRM_EVENT = 'del:confirm'

export default class DelCommand extends Command {
  static override info = {
    name: 'del',
    ...commandText('del'),
    aliases: ['deletar'],
    useWorkflow: true,
  }

  @DBOS.workflow()
  @CommandArgument([{ name: 'ids', type: CommandArgumentType.STRING, description: 'IDs dos cards separados por espaço' }])
  static override async execute(ctx: IncomingCommand, args: { ids: string }) {
    const { t, num, pick } = repliesIn(ctx.locale)
    const tokens = args.ids.split(/\s+/).filter(Boolean)

    if (tokens.length > MAX_IDS) {
      await reply(ctx, tooManyIds(ctx.locale))
      return
    }

    const requestedQty = parseIdQuantities(tokens)
    if (!requestedQty) {
      const invalid = tokens.find(t => !parseIdQuantities([t]))!
      await reply(ctx, fill(t.discard.invalidId, { id: escapeMarkdown(invalid) }))
      return
    }

    const user = await UsersDB.getUserByPlatformAccount(ctx.message.platform, ctx.message.author.id)
    if (!user) return

    const owned = await CardsDB.getOwnedCardQuantities(user.id, [...requestedQty.keys()])
    const ownedCountById = new Map(owned.map(o => [o.cardId, o.count]))

    const { enough: finalQty } = splitByOwned(requestedQty, ownedCountById)
    const finalIds = [...finalQty].flatMap(([id, count]) => Array<number>(count).fill(id))

    if (finalIds.length === 0) {
      await reply(ctx, t.discard.notEnough)
      return
    }

    const uniqueFinalIds = [...finalQty.keys()]

    const cards = await CardsDB.getCardsByIds(uniqueFinalIds)
    const cardsById = new Map(cards.map(c => [c.id, c]))

    const incomeInflationRate = await EconomyDB.getIncomeInflationRate()
    const estimatedTotal = uniqueFinalIds.reduce((sum, id) => {
      const qty = finalQty.get(id)!
      return sum + calculateCardDiscardReward(cardsById.get(id)!.rarityName, qty, incomeInflationRate)
    }, 0)
    const list = uniqueFinalIds.map(id => {
      const card = cardsById.get(id)!
      const qty = finalQty.get(id)!
      return `${card.rarityEmoji} \`${card.id}\`. **${escapeMarkdown(card.name)}**${qty > 1 ? ` (\`${qty}x\`)` : ''}`
    }).join('\n')

    const messageId = await reply(ctx, {
      content: `${fill(pick(t.discard.ask, finalIds.length), { count: finalIds.length })}\n\n${list}\n\n${fill(t.discard.reward, { coins: num(estimatedTotal) })}`,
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

    const result = await CardsDB.discardUserCards(user.id, finalIds)
    if (!result.ok) {
      await reply(ctx, {
        content: fill(t.discard.changed, { id: result.cardId }),
        editMessageId: confirmedMessageId,
      })
      return
    }

    await reply(ctx, {
      content: fill(pick(t.discard.done, finalIds.length), { count: finalIds.length, coins: num(result.totalCoinsAwarded) }),
      editMessageId: confirmedMessageId,
    })
  }
}
