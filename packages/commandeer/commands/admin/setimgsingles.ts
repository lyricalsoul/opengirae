import { Command, CommandArgument, CommandArgumentType } from '@girae/common/commands'
import { DiscotecaDB } from '@girae/database/discoteca'
import { escapeMarkdown } from '@girae/common/utilities/markdown'
import type { IncomingCommand } from '@girae/common/commands/types'
import { updateImage } from '../../services/staffImage'

export default class SetImgSinglesCommand extends Command {
  static override info = {
    guards: ['isAdmin'],
    name: 'setimgsingles',
    description: 'Define a imagem de banner da variante de singles de um gênero (staff)',
    usage: '/setimgsingles <ID ou nome do gênero>',
  }

  @CommandArgument([{ name: 'subcategory', type: CommandArgumentType.DISCOTECA_SUBCATEGORY, subcategoryType: 'single', description: 'ID ou nome da subcategoria de singles' }])
  static override async execute(ctx: IncomingCommand, args: { subcategory: { id: number; name: string } }) {
    await updateImage(ctx, {
      upload: 'discoteca-subcategories',
      save: imageUrl => DiscotecaDB.setSubcategoryImage(args.subcategory.id, imageUrl),
      audit: ['discoteca.subcategory.imageUpdate', { subcategoryId: args.subcategory.id, name: args.subcategory.name }],
      done: `Banner de **${escapeMarkdown(args.subcategory.name)}** atualizado.`,
    })
  }
}
