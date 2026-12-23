import { Command, CommandArgument, CommandArgumentType } from '@girae/common/commands'
import { DiscotecaDB } from '@girae/database/discoteca'
import { escapeMarkdown } from '@girae/common/utilities/markdown'
import type { IncomingCommand } from '@girae/common/commands/types'
import { updateImage } from '../../services/staffImage'

export default class SetImgArtistCommand extends Command {
  static override info = {
    guards: ['isAdmin'],
    name: 'setimgartist',
    description: 'Define a imagem de banner de um artista da Discoteca (staff)',
    usage: '/setimgartist <ID ou nome do artista>',
  }

  @CommandArgument([{ name: 'artist', type: CommandArgumentType.DISCOTECA_ARTIST, description: 'ID ou nome do artista' }])
  static override async execute(ctx: IncomingCommand, args: { artist: { id: number; name: string } }) {
    await updateImage(ctx, {
      upload: 'discoteca-artists',
      save: imageUrl => DiscotecaDB.setArtistImage(args.artist.id, imageUrl),
      audit: ['discoteca.artist.imageUpdate', { artistId: args.artist.id, name: args.artist.name }],
      done: `Banner do artista **${escapeMarkdown(args.artist.name)}** atualizado.`,
    })
  }
}
