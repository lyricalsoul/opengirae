import { Command, Page, CommandArgument, CommandArgumentType } from '@girae/common/commands'
import { CardsDB } from '@girae/database/cards'
import type { IncomingCommand, Platform } from '@girae/common/commands/types'
import { EMOJI } from '../../constants'
import { filterButtonsRow } from '@girae/common/utilities/pageFilters'
import { FILTERS, collectionCard, collectionHeader, loadSubcategoryCollection, showCollection } from '../../services/cards/subcategoryCollection'
import { FALLBACK_IMAGE } from './card'
import { fill } from '@girae/i18n'
import { repliesFor, type Replies } from '@girae/common/replies'
import { commandText } from '../../services/commandText'

async function renderPage(rawArg: string, page: number, viewerPlatformId: string, platform: Platform, say: Replies) {
  const { t } = say
  const loaded = await loadSubcategoryCollection(rawArg, viewerPlatformId, platform, page, 1)
  if (!loaded) return null

  const totalPages = Math.max(1, loaded.filteredTotal)
  const card = loaded.rows[0]
  return {
    content: `${collectionHeader(loaded, say)}
${card ? collectionCard(card) : t.common.noCards}

${card ? `${EMOJI.page} ${fill(t.collection.cardOf, { page: page + 1, total: totalPages })}\n` : ''}${EMOJI.browse} ${t.collection.cardDetails}`,
    photoUrl: card?.imageUrl ?? FALLBACK_IMAGE,
    hasNext: page < totalPages - 1,
    totalPages,
    extraRows: [filterButtonsRow(FILTERS, loaded.active, loaded.rest)],
  }
}

export default class CollectionImageCommand extends Command {
  static override info = {
    name: 'clcimg',
    ...commandText('clcimg'),
    aliases: ['subimg', 'colecimg'],
  }

  @CommandArgument([{ name: 'subcategory', type: CommandArgumentType.SUBCATEGORY, description: 'ID ou nome da subcategoria' }])
  static override async execute(ctx: IncomingCommand, args: { subcategory: NonNullable<Awaited<ReturnType<typeof CardsDB.getSubcategory>>> }) {
    await showCollection(ctx, 'clcimg', args.subcategory.id, renderPage)
  }

  @Page({ name: 'clcimg', restricted: true })
  static async clcimgPage(arg: string, page: number, authorId: string, platform: Platform) {
    return renderPage(arg, page, authorId, platform, await repliesFor(platform, authorId))
  }
}
