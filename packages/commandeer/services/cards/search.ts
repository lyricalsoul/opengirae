import { CardsDB } from '@girae/database/cards'
import { fill } from '@girae/i18n'
import type { Replies } from '@girae/common/replies'
import { escapeMarkdown } from '@girae/common/utilities/markdown'

const PAGE_SIZE = 10

export async function renderCardSearchResults(query: string, page: number, { t, pageOf }: Replies) {
  const results = await CardsDB.searchCardsByName(query, 100)
  const totalPages = Math.max(1, Math.ceil(results.length / PAGE_SIZE))
  const lines = results.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE)
    .map(c => `${c.rarityEmoji} \`${c.id}\`. **${escapeMarkdown(c.name)}** ${c.categoryEmoji ?? ''} _${escapeMarkdown(c.subcategoryName ?? '')}_`)

  return {
    content: `${fill(t.arguments.results, { count: results.length })}\n\n${lines.join('\n')}${pageOf(page, totalPages, '\n\n')}\n\n${t.arguments.useId}`,
    hasNext: page < totalPages - 1,
    totalPages,
  }
}
