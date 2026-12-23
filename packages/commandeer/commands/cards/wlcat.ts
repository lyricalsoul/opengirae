import { Command, CommandArgument, CommandArgumentType } from '@girae/common/commands'
import { reply } from '@girae/common/dbos/messaging'
import { CardsDB } from '@girae/database/cards'
import { UsersDB } from '@girae/database/users'
import type { IncomingCommand } from '@girae/common/commands/types'
import { escapeMarkdown } from '@girae/common/utilities/markdown'
import { capLines } from '@girae/common/utilities/capLines'
import { fill } from '@girae/i18n'
import { repliesIn } from '@girae/common/replies'
import { cardLabel } from '../../services/labels'
import { commandText } from '../../services/commandText'

type Subcategory = NonNullable<Awaited<ReturnType<typeof CardsDB.getSubcategory>>>

export default class WishlistCategoryCommand extends Command {
  static override info = {
    name: 'wlcat',
    ...commandText('wlcat'),
    aliases: ['wlcol', 'wishcol'],
  }

  @CommandArgument([{ name: 'subcategory', type: CommandArgumentType.SUBCATEGORY, description: 'ID ou nome da subcategoria' }])
  static override async execute(ctx: IncomingCommand, args: { subcategory: Subcategory }) {
    const viewer = await UsersDB.getUserByPlatformAccount(ctx.message.platform, ctx.message.author.id)
    if (!viewer) return

    const texts = repliesIn(ctx.locale).t.wish
    const name = escapeMarkdown(args.subcategory.name)
    const cardsInSubcategory = await CardsDB.getCardsInSubcategoryForUser(args.subcategory.id, viewer.id)
    if (cardsInSubcategory.length === 0) {
      await reply(ctx, fill(texts.collection.empty, { name }))
      return
    }

    const ids = cardsInSubcategory.map(c => c.id)
    const addedIds = new Set(await CardsDB.addToWishlist(viewer.id, ids))
    if (addedIds.size === 0) {
      await CardsDB.removeFromWishlist(viewer.id, ids)
      await reply(ctx, fill(texts.removed, { name }))
      return
    }

    const list = capLines(cardsInSubcategory.filter(c => addedIds.has(c.id)).map(cardLabel), undefined, ctx.locale)
    await reply(ctx, `${fill(texts.collection.added, { name, count: addedIds.size })}\n${list}`)
  }
}
