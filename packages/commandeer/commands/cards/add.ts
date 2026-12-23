import { Command } from '@girae/common/commands'
import type { IncomingCommand } from '@girae/common/commands/types'
import { cardTrade } from '../../services/trade/kinds'
import { changeOffer } from '../../services/trade/offerCommand'

export default class AddCommand extends Command {
  static override info = {
    name: 'add',
    description: 'Põe cards na troca em andamento',
    usage: '/add <nome ou ID do card> [ID2 ID3 ...] (ID:2 põe 2 cópias)',
    aliases: ['adicionar'],
  }

  static override async execute(ctx: IncomingCommand) {
    await changeOffer(ctx, cardTrade, 'add', this.info.usage)
  }
}
