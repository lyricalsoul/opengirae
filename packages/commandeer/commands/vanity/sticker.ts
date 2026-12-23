import { Command, CommandArgument, CommandArgumentType } from '@girae/common/commands'
import type { IncomingCommand } from '@girae/common/commands/types'
import { showVanity, type VanityItem } from '../../services/vanity/vanityBrowser'
import { commandText } from '../../services/commandText'

export default class StickerCommand extends Command {
  static override info = {
    name: 'sticker',
    ...commandText('sticker'),
    aliases: ['figurinha'],
  }

  @CommandArgument([{ name: 'item', type: CommandArgumentType.VANITY_ITEM, vanityType: 'sticker', nullable: true, description: 'ID ou nome da figurinha' }])
  static override async execute(ctx: IncomingCommand, args: { item?: VanityItem }) {
    await showVanity(ctx, 'sticker', args.item)
  }
}
