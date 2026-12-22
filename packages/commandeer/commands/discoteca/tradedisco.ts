import { Command, QuickView, CommandArgument, CommandArgumentType } from '@girae/common/commands'
import { DBOS } from '@dbos-inc/dbos-sdk'
import type { IncomingCommand, Platform } from '@girae/common/commands/types'
import { discotecaTrade } from '../../services/trade/kinds'

export default class TradeDiscoCommand extends Command {
  static override info = {
    name: 'tradedisco',
    description: 'Inicia uma troca de álbuns/singles com outro usuário',
    usage: '/tradedisco (em resposta ao usuário, ou /tradedisco @usuario)',
    aliases: ['trocardisco'],
    useWorkflow: true,
  }

  @DBOS.workflow()
  @CommandArgument([{ name: 'target', type: CommandArgumentType.USER_MENTION, description: 'Usuário para trocar itens' }])
  static override async execute(ctx: IncomingCommand, args: { target: string }) {
    await discotecaTrade.run(ctx, args.target)
  }

  @QuickView({ name: 'tradeDiscoItem' })
  static async tradeDiscoItem(arg: string, clickerUserId: string, platform: Platform): Promise<string> {
    return discotecaTrade.handleItemButton(arg, clickerUserId, platform)
  }

  @QuickView({ name: 'tradeReadyDisco' })
  static async tradeReadyDisco(_arg: string, clickerUserId: string): Promise<string> {
    return discotecaTrade.markReady(clickerUserId)
  }
}
