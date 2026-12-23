import { Command, CommandArgument, CommandArgumentType } from '@girae/common/commands'
import { DBOS } from '@dbos-inc/dbos-sdk'
import type { IncomingCommand } from '@girae/common/commands/types'
import { discotecaItems } from '../../services/items'
import { sellItems } from '../../services/sell'
import { commandText } from '../../services/commandText'

export default class VenderDiscoCommand extends Command {
  static override info = {
    name: 'venderdisco',
    ...commandText('venderdisco'),
    aliases: ['deletardisco', 'deldisco'],
    useWorkflow: true,
  }

  @DBOS.workflow()
  @CommandArgument([{ name: 'ids', type: CommandArgumentType.STRING, description: 'IDs dos itens separados por espaço' }])
  static override async execute(ctx: IncomingCommand, args: { ids: string }) {
    await sellItems(ctx, discotecaItems, VenderDiscoCommand.info, args.ids)
  }
}
