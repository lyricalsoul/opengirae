import { Command, Page } from '@girae/common/commands'
import type { IncomingCommand, Platform } from '@girae/common/commands/types'
import { commandText } from '../../services/commandText'
import { discotecaWishes, wish, wishlistPage } from '../../services/wishlist'

export default class WishDiscoCommand extends Command {
  static override info = {
    name: 'wishdisco',
    ...commandText('wishdisco'),
    aliases: ['wishlistdisco', 'wldisco'],
  }

  static override async execute(ctx: IncomingCommand) {
    await wish(ctx, discotecaWishes, this.info)
  }

  @Page({ name: 'wishdisco' })
  static async wishdiscoPage(arg: string, page: number, authorId: string, platform: Platform) {
    return wishlistPage(discotecaWishes, arg, page, authorId, platform)
  }
}
