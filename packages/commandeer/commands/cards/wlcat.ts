import { Command, CommandArgument, CommandArgumentType } from '@girae/common/commands'
import { reply } from '@girae/common/dbos/messaging'
import { CardsDB } from '@girae/database/cards'
import { UsersDB } from '@girae/database/users'
import type { IncomingCommand } from '@girae/common/commands/types'
import { escapeMarkdown } from '@girae/common/utilities/markdown'
import { capLines } from '@girae/common/utilities/capLines'

type Subcategory = NonNullable<Awaited<ReturnType<typeof CardsDB.getSubcategory>>>

export default class WishlistCategoryCommand extends Command {
  static override info = {
    name: 'wlcat',
    description: 'Adiciona ou remove todos os cards de uma subcategoria da sua lista de desejos',
    usage: '/wlcat <id ou nome da subcategoria>',
    aliases: ['wlcol', 'wishcol'],
  }

  @CommandArgument([{ name: 'subcategory', type: CommandArgumentType.SUBCATEGORY, description: 'ID ou nome da subcategoria' }])
  static override async execute(ctx: IncomingCommand, args: { subcategory: Subcategory }) {
    const viewer = await UsersDB.getUserByPlatformAccount(ctx.message.platform, ctx.message.author.id)
    if (!viewer) return

    const cardsInSubcategory = await CardsDB.getCardsInSubcategoryForUser(args.subcategory.id, viewer.id)
    if (cardsInSubcategory.length === 0) {
      await reply(ctx, `**${escapeMarkdown(args.subcategory.name)}** não tem nenhum card.`)
      return
    }

    const addedIds = new Set(await CardsDB.addManyToWishlist(viewer.id, cardsInSubcategory.map(c => c.id)))

    if (addedIds.size === 0) {
      await CardsDB.removeManyFromWishlist(viewer.id, cardsInSubcategory.map(c => c.id))
      await reply(ctx, `💔 **${escapeMarkdown(args.subcategory.name)}** foi removido da sua lista de desejos.`)
      return
    }

    const list = capLines(cardsInSubcategory
      .filter(c => addedIds.has(c.id))
      .map(c => `${c.rarityEmoji} \`${c.id}\`. **${escapeMarkdown(c.name)}**`))
    await reply(ctx, `💝 **Adicionados à lista de desejos (${escapeMarkdown(args.subcategory.name)}, ${addedIds.size}):**\n${list}`)
  }
}
