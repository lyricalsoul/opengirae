import { Command } from '@girae/common/commands'
import type { IncomingCommand } from '@girae/common/commands/types'
import { discotecaTrade } from '../../services/trade/kinds'
import { changeOffer } from '../../services/trade/offerCommand'
import { commandText } from '../../services/commandText'

export default class RemoveDiscoCommand extends Command {
  static override info = {
    name: 'removedisco',
    ...commandText('removedisco'),
    aliases: ['remdisco'],
  }

  static override async execute(ctx: IncomingCommand) {
    await changeOffer(ctx, discotecaTrade, 'remove', this.info.usage)
  }
}
