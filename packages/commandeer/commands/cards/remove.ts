import { Command } from '@girae/common/commands'
import type { IncomingCommand } from '@girae/common/commands/types'
import { cardTrade } from '../../services/trade/kinds'
import { changeOffer } from '../../services/trade/offerCommand'
import { commandText } from '../../services/commandText'

export default class RemoveCommand extends Command {
  static override info = {
    name: 'remove',
    ...commandText('remove'),
    aliases: ['rem'],
  }

  static override async execute(ctx: IncomingCommand) {
    await changeOffer(ctx, cardTrade, 'remove', this.info.usage)
  }
}
