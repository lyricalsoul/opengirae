import { Command, CommandArgument, CommandArgumentType } from '@girae/common/commands'
import { DBOS } from '@dbos-inc/dbos-sdk'
import { CardsDB } from '@girae/database/cards'
import { UsersDB } from '@girae/database/users'
import { EconomyDB } from '@girae/database/economy'
import { calculateCardDiscardReward } from '@girae/database/constants'
import { reply, recvPrompt } from '@girae/common/dbos/messaging'
import { MAX_IDS, TOO_MANY_IDS, parseIdQuantities, splitByOwned } from '../../services/commandArguments'
import type { IncomingCommand } from '@girae/common/commands/types'
import { escapeMarkdown } from '@girae/common/utilities/markdown'

const CONFIRM_EVENT = 'del:confirm'

export default class DelCommand extends Command {
  static override info = {
    name: 'del',
    description: 'Descarta cards em troca de moedas',
    usage: '/del <ID> [ID2] [ID3] ... (ID:15 descarta 15 cópias)',
    aliases: ['deletar'],
    useWorkflow: true,
  }

  @DBOS.workflow()
  @CommandArgument([{ name: 'ids', type: CommandArgumentType.STRING, description: 'IDs dos cards separados por espaço' }])
  static override async execute(ctx: IncomingCommand, args: { ids: string }) {
    const tokens = args.ids.split(/\s+/).filter(Boolean)

    if (tokens.length > MAX_IDS) {
      await reply(ctx, TOO_MANY_IDS)
      return
    }

    const requestedQty = parseIdQuantities(tokens)
    if (!requestedQty) {
      const invalid = tokens.find(t => !parseIdQuantities([t]))!
      await reply(ctx, `\`${escapeMarkdown(invalid)}\` não é um ID de card válido. Nenhum card foi removido.`)
      return
    }

    const user = await UsersDB.getUserByPlatformAccount(ctx.message.platform, ctx.message.author.id)
    if (!user) return

    const owned = await CardsDB.getOwnedCardQuantities(user.id, [...requestedQty.keys()])
    const ownedCountById = new Map(owned.map(o => [o.cardId, o.count]))

    const { enough: finalQty } = splitByOwned(requestedQty, ownedCountById)
    const finalIds = [...finalQty].flatMap(([id, count]) => Array<number>(count).fill(id))

    if (finalIds.length === 0) {
      await reply(ctx, 'Você não possui esses cards em quantidade suficiente.')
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
      content: `🗑 Descartar ${finalIds.length > 1 ? `${finalIds.length} cards` : 'este card'}?\n\n${list}\n\nVocê receberá **${estimatedTotal}** moedas. Essa ação não pode ser desfeita.`,
      eventName: CONFIRM_EVENT,
      restricted: 'author',
      options: [{ title: '✅ Confirmar', data: true }, { title: '❌ Cancelar', data: false }],
    })

    const selection = await recvPrompt<{ value: boolean, messageId?: string }>(CONFIRM_EVENT)
    const confirmedMessageId = selection?.messageId ?? messageId

    if (!selection?.value) {
      if (confirmedMessageId) await reply(ctx, { content: '❌ Descarte cancelado.', editMessageId: confirmedMessageId })
      return
    }

    const result = await CardsDB.discardUserCards(user.id, finalIds)
    if (!result.ok) {
      await reply(ctx, {
        content: `Você não possui mais o card \`${result.cardId}\` em quantidade suficiente. Nenhum card foi removido.`,
        editMessageId: confirmedMessageId,
      })
      return
    }

    await reply(ctx, {
      content: `🗑 ${finalIds.length > 1 ? `${finalIds.length} cards descartados` : 'Card descartado'}. Você recebeu **${result.totalCoinsAwarded}** moedas.`,
      editMessageId: confirmedMessageId,
    })
  }
}
