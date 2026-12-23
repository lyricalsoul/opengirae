import { Command, CommandArgument, CommandArgumentType } from '@girae/common/commands'
import { UsersDB } from '@girae/database/users'
import type { IncomingCommand } from '@girae/common/commands/types'
import { discotecaItems } from '../../services/items'
import { markTradable } from '../../services/trade/tradable'
import { commandText } from '../../services/commandText'

export default class NaoTrocoDiscoCommand extends Command {
  static override info = {
    name: 'naotrocodisco',
    ...commandText('naotrocodisco'),
  }

  @CommandArgument([{ name: 'entriesRaw', type: CommandArgumentType.STRING, description: 'ID(s) ou nome do álbum/single' }])
  static override async execute(ctx: IncomingCommand, args: { entriesRaw: string }) {
    const user = await UsersDB.getUserByPlatformAccount(ctx.message.platform, ctx.message.author.id)
    if (user) await markTradable(ctx, discotecaItems, this.info, user.id, args.entriesRaw, false)
  }
}
