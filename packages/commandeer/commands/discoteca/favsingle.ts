import { Command, CommandArgument, CommandArgumentType } from '@girae/common/commands'
import { DiscotecaDB } from '@girae/database/discoteca'
import type { IncomingCommand } from '@girae/common/commands/types'
import type { EntryDetails } from './disco'
import { setFavorite } from '../../services/users/favorites'
import { commandText } from '../../services/commandText'

export default class FavSingleCommand extends Command {
  static override info = {
    name: 'favsingle',
    ...commandText('favsingle'),
    aliases: ['favsgl'],
  }

  @CommandArgument([{ name: 'single', type: CommandArgumentType.DISCOTECA_ENTRY, entryType: 'single', description: 'ID ou nome do single' }])
  static override async execute(ctx: IncomingCommand, args: { single: EntryDetails }) {
    const { single } = args
    await setFavorite(ctx, {
      what: 'single', name: single.name,
      owned: userId => DiscotecaDB.getUserDiscoteca(userId, single.id),
      save: userId => DiscotecaDB.setFavoriteSingle(userId, single.id),
      photoUrl: () => single.artworkUrl,
    })
  }
}
