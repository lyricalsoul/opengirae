import { Command, CommandArgument, CommandArgumentType } from '@girae/common/commands'
import { DBOS } from '@dbos-inc/dbos-sdk'
import type { IncomingCommand } from '@girae/common/commands/types'
import { cardItems } from '../../services/items'
import { sellItems } from '../../services/sell'
import { commandText } from '../../services/commandText'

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
    await sellItems(ctx, cardItems, DelCommand.info, args.ids)
  }
}
