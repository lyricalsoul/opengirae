import { Command, CommandArgument, CommandArgumentType } from '@girae/common/commands'
import { CardsDB } from '@girae/database/cards'
import { UsersDB } from '@girae/database/users'
import { reply } from '@girae/common/dbos/messaging'
import type { IncomingCommand } from '@girae/common/commands/types'
import { escapeMarkdown } from '@girae/common/utilities/markdown'
import { capLines } from '@girae/common/utilities/capLines'
import { fill } from '@girae/i18n'
import { repliesIn } from '@girae/common/replies'
import { cardLabel } from '../../services/labels'
import { commandText } from '../../services/commandText'

export default class WishFaltanteClcCommand extends Command {
  static override info = {
    name: 'wishfaltanteclc',
    ...commandText('wishfaltanteclc'),
  }

  @CommandArgument([{ name: 'subcategory', type: CommandArgumentType.SUBCATEGORY }])
  static override async execute(ctx: IncomingCommand, args: { subcategory: NonNullable<Awaited<ReturnType<typeof CardsDB.getSubcategory>>> }) {
    const user = await UsersDB.getUserByPlatformAccount(ctx.message.platform, ctx.message.author.id)
    if (!user) return

    const { t, pick } = repliesIn(ctx.locale)
    const texts = t.wish.collection
    const name = escapeMarkdown(args.subcategory.name)
    const subcategoryCards = await CardsDB.getCardsInSubcategoryForUser(args.subcategory.id, user.id)
    const missing = subcategoryCards.filter(c => c.ownedCount === 0)
    if (missing.length === 0) {
      await reply(ctx, fill(texts.complete, { name }))
      return
    }

    const addedIds = await CardsDB.addToWishlist(user.id, missing.map(c => c.id))
    if (addedIds.length === 0) {
      await reply(ctx, fill(texts.allListed, { name }))
      return
    }

    const addedIdSet = new Set(addedIds)
    const list = capLines(missing.filter(c => addedIdSet.has(c.id)).map(cardLabel), undefined, ctx.locale)
    const skipped = missing.length - addedIds.length
    const skippedNote = skipped > 0 ? `\n\n${fill(pick(texts.skipped, skipped), { count: skipped })}` : ''

    await reply(ctx, `${fill(pick(texts.missingAdded, addedIds.length), { count: addedIds.length, name })}\n\n${list}${skippedNote}`)
  }
}
