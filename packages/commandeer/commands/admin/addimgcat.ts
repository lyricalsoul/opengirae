import { Command, CommandArgument, CommandArgumentType } from '@girae/common/commands'
import { CardsDB } from '@girae/database/cards'
import type { IncomingCommand } from '@girae/common/commands/types'
import { escapeMarkdown } from '@girae/common/utilities/markdown'
import { updateImage } from '../../services/staffImage'

export default class AddImageCategoryCommand extends Command {
  static override info = {
    guards: ['isAdmin'],
    name: 'addimgcat',
    description: 'Define a imagem de capa de uma categoria (staff)',
    usage: '/addimgcat <ID ou nome da categoria>',
    aliases: ['setimagecat', 'setimgcat']
  }

  @CommandArgument([{ name: 'category', type: CommandArgumentType.CATEGORY }])
  static override async execute(ctx: IncomingCommand, args: { category: NonNullable<Awaited<ReturnType<typeof CardsDB.getCategory>>> }) {
    await updateImage(ctx, {
      upload: 'categories',
      save: imageUrl => CardsDB.updateCategory(args.category.id, { drawImageUrl: imageUrl }),
      audit: ['category.imageUpdate', { categoryId: args.category.id, name: args.category.name }],
      done: `${args.category.emoji} Imagem da categoria **${escapeMarkdown(args.category.name)}** atualizada.`,
    })
  }
}
