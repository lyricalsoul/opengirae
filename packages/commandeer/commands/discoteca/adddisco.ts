import { Command } from '@girae/common/commands'
import type { IncomingCommand } from '@girae/common/commands/types'
import { discotecaTrade } from '../../services/trade/kinds'
import { changeOffer } from '../../services/trade/offerCommand'

export default class AddDiscoCommand extends Command {
  static override info = {
    name: 'adddisco',
    description: 'Põe álbuns e singles na troca em andamento',
    usage: '/adddisco <nome ou ID> [ID2 ID3 ...] (ID:2 põe 2 cópias)',
    aliases: ['adicionardisco'],
  }

  static override async execute(ctx: IncomingCommand) {
    await changeOffer(ctx, discotecaTrade, 'add', this.info.usage)
  }
}
