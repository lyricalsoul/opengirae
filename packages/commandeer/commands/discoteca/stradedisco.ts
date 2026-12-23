import { Command, CommandArgument, CommandArgumentType } from '@girae/common/commands'
import { DBOS } from '@dbos-inc/dbos-sdk'
import type { IncomingCommand } from '@girae/common/commands/types'
import { discotecaTrade } from '../../services/trade/kinds'
import { tradeOneForOne } from '../../services/trade/oneForOne'
import { commandText } from '../../services/commandText'

export default class SimpleTradeDiscoCommand extends Command {
  static override info = {
    name: 'stradedisco',
    ...commandText('stradedisco'),
    aliases: ['strocadisco'],
    useWorkflow: true,
  }

  @DBOS.workflow()
  @CommandArgument([
    { name: 'target', type: CommandArgumentType.USER_MENTION, description: 'Usuário para trocar itens' },
    { name: 'myEntry', type: CommandArgumentType.DISCOTECA_ENTRY, description: 'ID ou nome do seu álbum/single' },
    { name: 'theirEntry', type: CommandArgumentType.DISCOTECA_ENTRY, description: 'ID ou nome do álbum/single dele' },
  ])
  static override async execute(ctx: IncomingCommand, args: { target: string; myEntry: { id: number }; theirEntry: { id: number } }) {
    await tradeOneForOne(ctx, discotecaTrade, SimpleTradeDiscoCommand.info, args.target, args.myEntry.id, args.theirEntry.id)
  }
}
