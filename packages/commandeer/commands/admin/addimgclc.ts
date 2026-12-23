import { Command, CommandArgument, CommandArgumentType } from '@girae/common/commands'
import { CardsDB } from '@girae/database/cards'
import type { IncomingCommand } from '@girae/common/commands/types'
import { escapeMarkdown } from '@girae/common/utilities/markdown'
import { updateImage } from '../../services/staffImage'

export default class AddImageSubcategoryCommand extends Command {
  static override info = {
    guards: ['isAdmin'],
    name: 'addimgclc',
    description: 'Define a imagem de capa de uma subcategoria (staff)',
    usage: '/addimgclc <ID ou nome da subcategoria>',
    aliases: ['setimageclc', 'setimgclc']
  }

  @CommandArgument([{ name: 'subcategory', type: CommandArgumentType.SUBCATEGORY }])
  static override async execute(ctx: IncomingCommand, args: { subcategory: NonNullable<Awaited<ReturnType<typeof CardsDB.getSubcategory>>> }) {
    await updateImage(ctx, {
      upload: 'subcategories',
      save: imageUrl => CardsDB.updateSubcategory(args.subcategory.id, { imageUrl }),
      audit: ['subcategory.imageUpdate', { subcategoryId: args.subcategory.id, name: args.subcategory.name }],
      done: `Imagem da subcategoria **${escapeMarkdown(args.subcategory.name)}** atualizada.`,
    })
  }
}
