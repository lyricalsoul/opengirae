import { Command, CommandArgument, CommandArgumentType } from '@girae/common/commands'
import { DiscotecaDB } from '@girae/database/discoteca'
import type { IncomingCommand } from '@girae/common/commands/types'
import { prepareProfileCover } from '../../services/discoteca/profileMusic'
import type { EntryDetails } from './disco'
import { setFavorite } from '../../services/users/favorites'
import { commandText } from '../../services/commandText'

export default class FavAlbumCommand extends Command {
  static override info = {
    name: 'favalbum',
    ...commandText('favalbum'),
    aliases: ['favalb'],
  }

  @CommandArgument([{ name: 'album', type: CommandArgumentType.DISCOTECA_ENTRY, entryType: 'album', description: 'ID ou nome do álbum' }])
  static override async execute(ctx: IncomingCommand, args: { album: EntryDetails }) {
    const { album } = args
    const saved = await setFavorite(ctx, {
      what: 'album', name: album.name,
      owned: userId => DiscotecaDB.getUserDiscoteca(userId, album.id),
      save: userId => DiscotecaDB.setFavoriteAlbum(userId, album.id),
      photoUrl: () => album.animatedArtworkUrl ?? album.artworkUrl,
    })
    if (saved) void prepareProfileCover(ctx.message.platform, ctx.message.author.id)
  }
}
