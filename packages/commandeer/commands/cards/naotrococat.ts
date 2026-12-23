import { Command, CommandArgument, CommandArgumentType } from '@girae/common/commands'
import { reply } from '@girae/common/dbos/messaging'
import { CardsDB } from '@girae/database/cards'
import { UsersDB } from '@girae/database/users'
import type { IncomingCommand } from '@girae/common/commands/types'
import { escapeMarkdown } from '@girae/common/utilities/markdown'
import { capLines } from '@girae/common/utilities/capLines'

type Subcategory = NonNullable<Awaited<ReturnType<typeof CardsDB.getSubcategory>>>

export default class NaoTrocoCatCommand extends Command {
  static override info = {
    name: 'naotrococat',
    description: 'Marca todos os cards que você tem de uma coleção como não trocáveis',
    usage: '/naotrococat <id ou nome da coleção>',
    aliases: ['naotrococol', 'ntcat'],
  }

  @CommandArgument([{ name: 'subcategory', type: CommandArgumentType.SUBCATEGORY, description: 'ID ou nome da coleção' }])
  static override async execute(ctx: IncomingCommand, args: { subcategory: Subcategory }) {
    const user = await UsersDB.getUserByPlatformAccount(ctx.message.platform, ctx.message.author.id)
    if (!user) return

    const cardIds = await CardsDB.setSubcategoryCardsTradable(user.id, args.subcategory.id, false)
    if (cardIds.length === 0) {
      await reply(ctx, `😂 Não troca o que? Você não tem nenhum card de **${escapeMarkdown(args.subcategory.name)}**.`)
      return
    }

    const cards = await CardsDB.getCardsByIds(cardIds)
    const list = capLines(cards.map(c => `${c.rarityEmoji} \`${c.id}\`. **${escapeMarkdown(c.name)}**`))
    await reply(ctx, `🔒 **Marcados como não trocáveis (${escapeMarkdown(args.subcategory.name)}, ${cards.length}):**\n${list}`)
  }
}
