import { Command, Page, CommandArgument, CommandArgumentType } from '@girae/common/commands'
import type { IncomingCommand, Platform } from '@girae/common/commands/types'
import { EMOJI } from '../../constants'
import { filterButtonsRow } from '@girae/common/utilities/pageFilters'
import { FILTERS, collectionCard, collectionHeader, loadSubcategoryCollection, showCollection } from '../../services/cards/subcategoryCollection'
import { CardsDB } from '@girae/database/cards'
import { repliesFor, type Replies } from '@girae/common/replies'
import { commandText } from '../../services/commandText'

const PAGE_SIZE = 20

async function renderPage(rawArg: string, page: number, viewerPlatformId: string, platform: Platform, say: Replies) {
  const { t, pageOf } = say
  const loaded = await loadSubcategoryCollection(rawArg, viewerPlatformId, platform, page, PAGE_SIZE)
  if (!loaded) return null

  const totalPages = Math.max(1, Math.ceil(loaded.filteredTotal / PAGE_SIZE))
  return {
    content: `${collectionHeader(loaded, say)}
${loaded.rows.map(collectionCard).join('\n') || t.common.noCards}

${pageOf(page, totalPages, '', '\n')}${EMOJI.browse} ${t.common.seeCard}`,
    photoUrl: loaded.subcategory.imageUrl ?? undefined,
    hasNext: page < totalPages - 1,
    totalPages,
    extraRows: [filterButtonsRow(FILTERS, loaded.active, loaded.rest)],
  }
}

export default class CollectionCommand extends Command {
  static override info = {
    name: 'clc',
    ...commandText('clc'),
    aliases: ['sub', 'colec', 'collec', 'col'],
  }

  @CommandArgument([{ name: 'subcategory', type: CommandArgumentType.SUBCATEGORY, description: 'ID ou nome da subcategoria' }])
  static override async execute(ctx: IncomingCommand, args: { subcategory: NonNullable<Awaited<ReturnType<typeof CardsDB.getSubcategory>>> }) {
    await showCollection(ctx, 'clc', args.subcategory.id, renderPage)
  }

  @Page({ name: 'clc', restricted: true })
  static async clcPage(arg: string, page: number, authorId: string, platform: Platform) {
    return renderPage(arg, page, authorId, platform, await repliesFor(platform, authorId))
  }
}
