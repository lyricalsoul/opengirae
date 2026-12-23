import { Command, CommandArgument, CommandArgumentType } from '@girae/common/commands'
import { DBOS } from '@dbos-inc/dbos-sdk'
import type { IncomingCommand } from '@girae/common/commands/types'
import { donateItems, discotecaDonation } from '../../services/donations/donate'
import { commandText } from '../../services/commandText'

export default class DoarDiscoCommand extends Command {
  static override info = {
    name: 'doardisco',
    ...commandText('doardisco'),
    aliases: ['micardisco'],
    useWorkflow: true,
  }

  @DBOS.workflow()
  @CommandArgument([
    { name: 'target', type: CommandArgumentType.USER_MENTION },
    { name: 'entriesRaw', type: CommandArgumentType.STRING, nullable: true },
  ])
  static override async execute(ctx: IncomingCommand, args: { target: string; entriesRaw?: string }) {
    await donateItems(ctx, discotecaDonation, DoarDiscoCommand.info, args.target, args.entriesRaw)
  }
}
