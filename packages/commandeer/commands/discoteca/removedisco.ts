import { Command } from '@girae/common/commands'
import type { IncomingCommand } from '@girae/common/commands/types'
import { discotecaTrade } from '../../services/trade/kinds'
import { changeOffer } from '../../services/trade/offerCommand'

export default class RemoveDiscoCommand extends Command {
  static override info = {
    name: 'removedisco',
    description: 'Tira álbuns e singles da troca em andamento',
    usage: '/removedisco <nome ou ID> [ID2 ID3 ...] (ID:2 tira 2 cópias)',
    aliases: ['remdisco'],
  }

  static override async execute(ctx: IncomingCommand) {
    await changeOffer(ctx, discotecaTrade, 'remove', this.info.usage)
  }
}
