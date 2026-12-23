import { Command, CommandArgument, CommandArgumentType } from '@girae/common/commands'
import type { IncomingCommand } from '@girae/common/commands/types'
import { markCollectionTradable } from '../../services/trade/tradable'
import { commandText } from '../../services/commandText'

export default class NaoTrocoCatCommand extends Command {
  static override info = {
    name: 'naotrococat',
    ...commandText('naotrococat'),
    aliases: ['naotrococol', 'ntcat'],
  }

  @CommandArgument([{ name: 'subcategory', type: CommandArgumentType.SUBCATEGORY, description: 'ID ou nome da coleção' }])
  static override async execute(ctx: IncomingCommand, args: { subcategory: { id: number; name: string } }) {
    await markCollectionTradable(ctx, args.subcategory, false)
  }
}
