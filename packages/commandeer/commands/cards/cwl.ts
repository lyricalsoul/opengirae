import { Command, CommandArgument, CommandArgumentType } from '@girae/common/commands'
import { DBOS } from '@dbos-inc/dbos-sdk'
import { reply } from '@girae/common/dbos/messaging'
import { CardsDB } from '@girae/database/cards'
import { UsersDB } from '@girae/database/users'
import { fill } from '@girae/i18n'
import { repliesIn } from '@girae/common/replies'
import { resolveCardByIdOrName, resolveIdQuantities } from '../../services/commandArguments'
import { cardItems } from '../../services/items'
import { confirmByAuthor } from '../../services/prompts'
import { replyChanges } from '../../services/wishlist'
import type { IncomingCommand } from '@girae/common/commands/types'
import { commandText, replyUsage } from '../../services/commandText'

export default class ClearWishlistCommand extends Command {
  static override info = {
    name: 'cwl',
    ...commandText('cwl'),
    aliases: ['cleanwl'],
    useWorkflow: true,
  }

  @DBOS.workflow()
  @CommandArgument([{ name: 'cardsRaw', type: CommandArgumentType.STRING, nullable: true }])
  static override async execute(ctx: IncomingCommand, args: { cardsRaw?: string }) {
    const viewer = await UsersDB.getUserByPlatformAccount(ctx.message.platform, ctx.message.author.id)
    if (!viewer) return

    const { t, pick } = repliesIn(ctx.locale)

    if (!args.cardsRaw) {
      const { total } = await CardsDB.getWishlist(viewer.id, { limit: 1 })
      if (total === 0) {
        await reply(ctx, t.wish.clear.empty)
        return
      }
      if (!(await confirmByAuthor(ctx, 'cwl:confirm', { content: fill(pick(t.wish.clear.ask, total), { count: total }), danger: true }))) return
      await CardsDB.clearWishlist(viewer.id)
      await reply(ctx, t.wish.clear.done)
      return
    }

    const picked = await resolveIdQuantities(args.cardsRaw, resolveCardByIdOrName, ctx.locale)
    if (!picked.ok) {
      if (picked.message) await reply(ctx, picked.message)
      else await replyUsage(ctx, ClearWishlistCommand.info)
      return
    }
    const ids = [...picked.quantities.keys()]
    const removed = await CardsDB.removeFromWishlist(viewer.id, ids)
    if (removed.length === 0) {
      await reply(ctx, t.wish.noneListed)
      return
    }
    const notListed = ids.filter(id => !removed.includes(id)).map(id => `\`${id}\``)
    await replyChanges(ctx, cardItems, [], removed, notListed.length > 0 ? fill(t.wish.notListed, { ids: notListed.join(', ') }) : '')
  }
}
