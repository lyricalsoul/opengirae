import { Command, Page, CommandArgument, CommandArgumentType } from '@girae/common/commands'
import type { IncomingCommand, Platform } from '@girae/common/commands/types'
import { entriesPage, showEntries, type EntryDetails } from './disco'
import { commandText } from '../../services/commandText'

export default class AlbunsCommand extends Command {
  static override info = {
    name: 'albuns',
    ...commandText('albuns'),
    aliases: ['albums', 'album'],
  }

  @CommandArgument([{ name: 'query', type: CommandArgumentType.DISCOTECA_ENTRY, entryType: 'album', nullable: true }])
  static override async execute(ctx: IncomingCommand, args: { query?: EntryDetails }) {
    await showEntries(ctx, 'album', 'albuns', args.query)
  }

  @Page({ name: 'albuns', restricted: true })
  static async albunsPage(arg: string, page: number, authorId: string, platform: Platform) {
    return entriesPage('album', arg, page, authorId, platform)
  }
}
