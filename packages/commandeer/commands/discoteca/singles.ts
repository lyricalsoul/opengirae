import { Command, Page, CommandArgument, CommandArgumentType } from '@girae/common/commands'
import type { IncomingCommand, Platform } from '@girae/common/commands/types'
import { entriesPage, showEntries, type EntryDetails } from './disco'
import { commandText } from '../../services/commandText'

export default class SinglesCommand extends Command {
  static override info = {
    name: 'singles',
    ...commandText('singles'),
    aliases: ['single'],
  }

  @CommandArgument([{ name: 'query', type: CommandArgumentType.DISCOTECA_ENTRY, entryType: 'single', nullable: true }])
  static override async execute(ctx: IncomingCommand, args: { query?: EntryDetails }) {
    await showEntries(ctx, 'single', 'singles', args.query)
  }

  @Page({ name: 'singles', restricted: true })
  static async singlesPage(arg: string, page: number, authorId: string, platform: Platform) {
    return entriesPage('single', arg, page, authorId, platform)
  }
}
