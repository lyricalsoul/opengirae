import { Command, CommandArgument, CommandArgumentType } from '@girae/common/commands'
import { DBOS } from '@dbos-inc/dbos-sdk'
import type { IncomingCommand } from '@girae/common/commands/types'
import { cardTrade } from '../../services/trade/kinds'
import { tradeOneForOne } from '../../services/trade/oneForOne'
import { commandText } from '../../services/commandText'

export default class SimpleTradeCommand extends Command {
  static override info = {
    name: 'strade',
    ...commandText('strade'),
    aliases: ['strocar', 'stroca'],
    useWorkflow: true,
  }

  @DBOS.workflow()
  @CommandArgument([
    { name: 'target', type: CommandArgumentType.USER_MENTION, description: 'Usuário para trocar cartas' },
    { name: 'myCard', type: CommandArgumentType.CARD, description: 'ID ou nome do seu personagem' },
    { name: 'theirCard', type: CommandArgumentType.CARD, description: 'ID ou nome do personagem dele' },
  ])
  static override async execute(ctx: IncomingCommand, args: { target: string; myCard: { id: number }; theirCard: { id: number } }) {
    await tradeOneForOne(ctx, cardTrade, SimpleTradeCommand.info, args.target, args.myCard.id, args.theirCard.id)
  }
}
