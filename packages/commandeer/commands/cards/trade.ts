import { Command, QuickView, CommandArgument, CommandArgumentType } from '@girae/common/commands'
import { DBOS } from '@dbos-inc/dbos-sdk'
import type { IncomingCommand, Platform } from '@girae/common/commands/types'
import { cardTrade } from '../../services/trade/kinds'

export default class TradeCommand extends Command {
  static override info = {
    name: 'trade',
    description: 'Inicia uma troca de cartas com outro usuário',
    usage: '/trade (em resposta ao usuário, ou /trade @usuario)',
    aliases: ['trocar', 'troca'],
    useWorkflow: true,
  }

  @DBOS.workflow()
  @CommandArgument([{ name: 'target', type: CommandArgumentType.USER_MENTION, description: 'Usuário para trocar cartas' }])
  static override async execute(ctx: IncomingCommand, args: { target: string }) {
    await cardTrade.run(ctx, args.target)
  }

  @QuickView({ name: 'tradeCard' })
  static async tradeCard(arg: string, clickerUserId: string, platform: Platform): Promise<string> {
    return cardTrade.handleItemButton(arg, clickerUserId, platform)
  }

  @QuickView({ name: 'tradeReady' })
  static async tradeReady(_arg: string, clickerUserId: string): Promise<string> {
    return cardTrade.markReady(clickerUserId)
  }
}
