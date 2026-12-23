import { Command, CommandArgument, CommandArgumentType } from '@girae/common/commands'
import { DBOS } from '@dbos-inc/dbos-sdk'
import type { IncomingCommand } from '@girae/common/commands/types'
import { donateItems, cardDonation } from '../../services/donations/donate'
import { commandText } from '../../services/commandText'

export default class DoarCommand extends Command {
  static override info = {
    name: 'doar',
    ...commandText('doar'),
    useWorkflow: true,
  }

  @DBOS.workflow()
  @CommandArgument([
    { name: 'target', type: CommandArgumentType.USER_MENTION },
    { name: 'cardsRaw', type: CommandArgumentType.STRING, nullable: true },
  ])
  static override async execute(ctx: IncomingCommand, args: { target: string; cardsRaw?: string }) {
    await donateItems(ctx, cardDonation, DoarCommand.info, args.target, args.cardsRaw)
  }
}
