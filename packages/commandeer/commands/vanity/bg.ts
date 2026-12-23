import { Command, Page, CommandArgument, CommandArgumentType } from '@girae/common/commands'
import type { IncomingCommand, Platform } from '@girae/common/commands/types'
import { repliesFor } from '@girae/common/replies'
import { renderVanityBrowsePage, showVanity, type VanityItem } from '../../services/vanity/vanityBrowser'
import { commandText } from '../../services/commandText'

export default class BackgroundCommand extends Command {
  static override info = {
    name: 'bg',
    ...commandText('bg'),
    aliases: ['background', 'papeldeparede'],
  }

  @CommandArgument([{ name: 'item', type: CommandArgumentType.VANITY_ITEM, vanityType: 'background', nullable: true, description: 'ID ou nome do fundo' }])
  static override async execute(ctx: IncomingCommand, args: { item?: VanityItem }) {
    await showVanity(ctx, 'background', args.item)
  }

  @Page({ name: 'vanities', restricted: true })
  static async vanitiesPage(arg: string, page: number, authorId: string, platform: Platform) {
    return renderVanityBrowsePage(arg, page, authorId, platform, await repliesFor(platform, authorId))
  }
}
