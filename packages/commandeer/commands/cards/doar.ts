import { Command, CommandArgument, CommandArgumentType } from '@girae/common/commands'
import { DBOS } from '@dbos-inc/dbos-sdk'
import { CardsDB, InsufficientCardError } from '@girae/database/cards'
import { UsersDB } from '@girae/database/users'
import { EconomyDB } from '@girae/database/economy'
import { AuditDB } from '@girae/database/audit'
import { reply } from '@girae/common/dbos/messaging'
import { resolveDonationParties, confirmByAuthor, reportTransferFailure } from '../../services/donations/shared'
import { buildCtx } from '../../services/syntheticCtx'
import { resolveCardByIdOrName, resolveIdQuantities, splitByOwned } from '../../services/commandArguments'
import type { IncomingCommand } from '@girae/common/commands/types'
import { escapeMarkdown } from '@girae/common/utilities/markdown'
import { mention } from '@girae/common/utilities/mention'
import { emitCardsNew } from '../../loaders/hooks'

const CONFIRM_EVENT = 'doar:confirm'

export default class DoarCommand extends Command {
  static override info = {
    name: 'doar',
    description: 'Doa cards para outra pessoa',
    usage: '/doar <ID ou nome do usuário> <id ou nome do card> [id2 id3 ...] (ID:15 doa 15 cópias; * doa tudo; também funciona em resposta ao usuário)',
    aliases: ['micar', 'imicae'],
    useWorkflow: true,
  }

  @DBOS.workflow()
  @CommandArgument([
    { name: 'target', type: CommandArgumentType.USER_MENTION },
    { name: 'cardsRaw', type: CommandArgumentType.STRING, nullable: true },
  ])
  static override async execute(ctx: IncomingCommand, args: { target: string; cardsRaw?: string }) {
    if (!args.cardsRaw) {
      await reply(ctx, `Uso: \`${DoarCommand.info.usage}\``)
      return
    }

    const parties = await resolveDonationParties(ctx, args.target, 'cartas')
    if (!parties) return
    const { platform, donor, recipient } = parties

    let offerA: { cardId: number; count: number }[]
    let confirmContent: string
    let successList: string

    if (args.cardsRaw.trim() === '*') {
      const owned = await CardsDB.getAllOwnedCardIds(donor.id)
      if (owned.length === 0) {
        await reply(ctx, 'Você não tem nenhuma carta para doar.')
        return
      }
      offerA = owned.map(o => ({ cardId: o.cardId, count: o.count }))
      confirmContent = `Quer doar todos os seus cards (**${offerA.length}**) para **${escapeMarkdown(recipient.displayName)}**?`
      successList = ''
    } else {
      const picked = await resolveIdQuantities(args.cardsRaw, resolveCardByIdOrName)
      if (!picked.ok) {
        await reply(ctx, picked.message ?? `Uso: \`${DoarCommand.info.usage}\``)
        return
      }

      const owned = await CardsDB.getOwnedCardQuantities(donor.id, [...picked.quantities.keys()])
      const ownedCountById = new Map(owned.map(o => [o.cardId, o.count]))

      const { enough: finalQty, missing: skippedIds } = splitByOwned(picked.quantities, ownedCountById)

      if (finalQty.size === 0) {
        await reply(ctx, 'Você não tem essas cartas em quantidade suficiente.')
        return
      }

      const validIds = [...finalQty.keys()]
      const cardDetails = await CardsDB.getCardsByIds(validIds)
      const cardsById = new Map(cardDetails.map(c => [c.id, c]))
      const list = validIds.map(id => {
        const c = cardsById.get(id)
        const qty = finalQty.get(id)!
        const qtySuffix = qty > 1 ? ` (\`${qty}x\`)` : ''
        return c ? `${c.rarityEmoji} \`${c.id}\`. **${escapeMarkdown(c.name)}**${qtySuffix}` : `\`${id}\`${qtySuffix}`
      }).join('\n')
      const skippedNote = skippedIds.length > 0 ? `\n\n⚠️ Ignoradas (você não tem em quantidade suficiente): ${skippedIds.map(id => `\`${id}\``).join(', ')}` : ''

      offerA = validIds.map(id => ({ cardId: id, count: finalQty.get(id)! }))
      const totalQty = offerA.reduce((sum, o) => sum + o.count, 0)
      confirmContent = `Doar **${totalQty}** carta(s) para **${escapeMarkdown(recipient.displayName)}**?\n\n${list}${skippedNote}`
      successList = `\n\n${list}`
    }

    if (!(await confirmByAuthor(ctx, CONFIRM_EVENT, confirmContent))) return


    const cardCount = offerA.reduce((sum, o) => sum + o.count, 0)
    let crossings: { userId: number; cardId: number; previousCount: number; newCount: number }[]
    try {
      const incomeInflationRate = await EconomyDB.getIncomeInflationRate()
      const result = await CardsDB.executeTrade(donor.id, offerA, recipient.id, [], incomeInflationRate)
      crossings = result.crossings
    } catch (e) {
      if (e instanceof InsufficientCardError) {
        await reply(ctx, 'Não foi possível completar a doação: você não tem mais uma das cartas selecionadas.')
      } else {
        await reportTransferFailure(ctx, 'doar', 'doação', e)
      }
      return
    }

    await AuditDB.log(donor.id, 'card.doar', { recipientUserId: recipient.id, cards: offerA })

    const dm = buildCtx(platform, args.target, recipient.displayName, args.target)
    await reply(dm, `💱 ${mention(platform, ctx.message.author.id, donor.displayName)} te doou **${cardCount}** carta(s)!${successList}`)

    await reply(ctx, `💱 Pronto! **${cardCount}** carta(s) foram doadas para **${escapeMarkdown(recipient.displayName)}**.`)

    await emitCardsNew(recipient.id, args.target, recipient.displayName, platform, crossings.filter(c => c.userId === recipient.id))
  }
}
