import { Command } from '@girae/common/commands'
import type { IncomingCommand } from '@girae/common/commands/types'
import { cardTrade } from '../../services/trade/kinds'
import { changeOffer } from '../../services/trade/offerCommand'

export default class RemoveCommand extends Command {
  static override info = {
    name: 'remove',
    description: 'Tira cards da troca em andamento',
    usage: '/remove <nome ou ID do card> [ID2 ID3 ...] (ID:2 tira 2 cópias)',
    aliases: ['rem'],
  }

  static override async execute(ctx: IncomingCommand) {
    await changeOffer(ctx, cardTrade, 'remove', this.info.usage)
  }
}
