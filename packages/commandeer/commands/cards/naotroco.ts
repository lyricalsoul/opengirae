import { Command, Page, CommandArgument, CommandArgumentType } from '@girae/common/commands'
import { UsersDB } from '@girae/database/users'
import type { IncomingCommand, Platform } from '@girae/common/commands/types'
import { cardItems } from '../../services/items'
import { markTradable } from '../../services/trade/tradable'
import { replyTradableList, tradableListPage } from '../../services/trade/tradableList'
import { commandText } from '../../services/commandText'

export default class NaoTrocoCommand extends Command {
  static override info = {
    name: 'naotroco',
    ...commandText('naotroco'),
    aliases: ['nl', 'nt', 'dt', 'donttrade'],
  }

  @CommandArgument([{ name: 'cardsRaw', type: CommandArgumentType.STRING, nullable: true, description: 'ID(s) ou nome do card' }])
  static override async execute(ctx: IncomingCommand, args: { cardsRaw?: string }) {
    const user = await UsersDB.getUserByPlatformAccount(ctx.message.platform, ctx.message.author.id)
    if (!user) return
    if (args.cardsRaw) await markTradable(ctx, cardItems, this.info, user.id, args.cardsRaw, false)
    else await replyTradableList(ctx, user, false)
  }

  @Page({ name: 'naotroco' })
  static async naotrocoListPage(arg: string, page: number, authorId: string, platform: Platform) {
    return tradableListPage(false, arg, page, authorId, platform)
  }
}
