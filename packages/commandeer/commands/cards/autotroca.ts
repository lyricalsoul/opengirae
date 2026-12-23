import { Command, QuickView } from '@girae/common/commands'
import { reply } from '@girae/common/dbos/messaging'
import { UsersDB } from '@girae/database/users'
import { CardsDB } from '@girae/database/cards'
import type { IncomingCommand, Platform } from '@girae/common/commands/types'
import { AUTOTROCA_BULK_QUICKVIEW, autotrocaContent, autotrocaBulkButton } from '../../services/cards/autotroca'

export default class AutotrocaCommand extends Command {
  static override info = {
    name: 'autotroca',
    description: 'Escolhe se os cards novos já chegam como trocáveis',
    usage: '/autotroca',
  }

  static override async execute(ctx: IncomingCommand) {
    const user = await UsersDB.getUserByPlatformAccount(ctx.message.platform, ctx.message.author.id)
    if (!user) return

    const enabled = !user.makeCardsTradeableByDefault
    await UsersDB.setMakeCardsTradeableByDefault(user.id, enabled)
    await reply(ctx, {
      content: autotrocaContent(enabled),
      buttons: [autotrocaBulkButton(enabled)],
    })
  }

  @QuickView({ name: AUTOTROCA_BULK_QUICKVIEW })
  static async applyToExistingCards(arg: string, clickerUserId: string, platform: Platform): Promise<string> {
    const tradable = arg === 'true'
    const user = await UsersDB.getUserByPlatformAccount(platform, clickerUserId)
    if (!user) return 'Erro ao atualizar seus cards.'

    const count = await CardsDB.setAllUserCardsTradable(user.id, tradable)
    return tradable
      ? `✅ ${count} card${count === 1 ? '' : 's'} marcado${count === 1 ? '' : 's'} como trocável.`
      : `✅ ${count} card${count === 1 ? '' : 's'} marcado${count === 1 ? '' : 's'} como não trocável.`
  }
}
