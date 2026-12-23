import { Command, Page } from '@girae/common/commands'
import type { IncomingCommand, Platform } from '@girae/common/commands/types'
import { commandText } from '../../services/commandText'
import { cardWishes, wish, wishlistPage } from '../../services/wishlist'

export default class WishCommand extends Command {
  static override info = {
    name: 'wish',
    ...commandText('wish'),
    aliases: ['wishlist', 'wl'],
  }

  static override async execute(ctx: IncomingCommand) {
    await wish(ctx, cardWishes, this.info)
  }

  @Page({ name: 'wish' })
  static async wishPage(arg: string, page: number, authorId: string, platform: Platform) {
    return wishlistPage(cardWishes, arg, page, authorId, platform)
  }
}
