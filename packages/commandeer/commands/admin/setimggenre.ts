import { Command, CommandArgument, CommandArgumentType } from '@girae/common/commands'
import { DiscotecaDB } from '@girae/database/discoteca'
import { escapeMarkdown } from '@girae/common/utilities/markdown'
import type { IncomingCommand } from '@girae/common/commands/types'
import { updateImage } from '../../services/staffImage'

export default class SetImgGenreCommand extends Command {
  static override info = {
    guards: ['isAdmin'],
    name: 'setimggenre',
    description: 'Define a imagem de banner de um gênero da Discoteca (staff)',
    usage: '/setimggenre <ID ou nome do gênero>',
    aliases: ['setimggenero'],
  }

  @CommandArgument([{ name: 'genre', type: CommandArgumentType.DISCOTECA_GENRE, description: 'ID ou nome do gênero' }])
  static override async execute(ctx: IncomingCommand, args: { genre: { id: number; name: string } }) {
    await updateImage(ctx, {
      upload: 'discoteca-genres',
      save: imageUrl => DiscotecaDB.setGenreImage(args.genre.id, imageUrl),
      audit: ['discoteca.genre.imageUpdate', { genreId: args.genre.id, name: args.genre.name }],
      done: `Banner do gênero **${escapeMarkdown(args.genre.name)}** atualizado.`,
    })
  }
}
