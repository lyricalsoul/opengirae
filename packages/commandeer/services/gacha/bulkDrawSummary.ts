import type { BulkDrawResult } from '@girae/database/gacha'
import { generateWishlistImage } from '@girae/common/ditto'
import { escapeMarkdown } from '@girae/common/utilities/markdown'
import { rawClient } from '@girae/common/queue'
import { fill, type Locale } from '@girae/i18n'
import { repliesIn, type Replies } from '@girae/common/replies'
import { EMOJI } from '../../constants'

const PAGE_SIZE = 10
const SUMMARY_CACHE_TTL_SECONDS = 10 * 60

const line = (r: BulkDrawResult) =>
  `${r.card.rarityEmoji} \`${r.card.id}\`. **${escapeMarkdown(r.card.name)}** ${r.categoryEmoji} _${escapeMarkdown(r.subcategoryName)}_${r.isFromFavorite ? ' 💝' : ''}`

export const completionLines = ({ t }: Replies, completed: { subcategoryName: string }[]) =>
  completed.map(c => fill(t.common.collectionCompleted, { name: escapeMarkdown(c.subcategoryName) })).join('\n')

const byRarity = (a: BulkDrawResult, b: BulkDrawResult) => a.card.rarityWeight - b.card.rarityWeight

export interface BulkDrawSummaryData {
  header: string
  ordered: BulkDrawResult[]
  photoUrl?: string
  locale?: Locale
}

export async function buildBulkDrawSummary(
  results: BulkDrawResult[],
  { locale, t, pick }: Replies,
  opts: { splitFavorites: boolean },
): Promise<BulkDrawSummaryData> {
  const count = results.length
  const header = count === 0
    ? t.girar.nothingDrawn
    : fill(pick(t.girar.summary, count), { count })

  const ordered = opts.splitFavorites
    ? [...results.filter(r => r.isFromFavorite).sort(byRarity), ...results.filter(r => !r.isFromFavorite).sort(byRarity)]
    : [...results].sort(byRarity)

  const dittoCards = ordered
    .filter(r => r.card.imageUrl)
    .slice(0, 10)
    .map(r => ({ id: r.card.id, name: r.card.name, imageUrl: r.card.imageUrl! }))
  const image = dittoCards.length > 0 ? await generateWishlistImage(dittoCards) : null

  return { header, ordered, photoUrl: image?.url, locale }
}

export function renderBulkDrawSummaryPage(data: BulkDrawSummaryData, page: number) {
  const totalPages = Math.max(1, Math.ceil(data.ordered.length / PAGE_SIZE))
  const slice = data.ordered.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE)
  const pageInfo = totalPages > 1 ? `\n\n${EMOJI.page} ${fill(repliesIn(data.locale).t.common.page, { page: page + 1, total: totalPages })}` : ''
  const content = data.ordered.length === 0
    ? data.header
    : `${data.header}\n\n${slice.map(line).join('\n')}${pageInfo}`

  return { content, photoUrl: data.photoUrl, hasNext: page < totalPages - 1, totalPages }
}

const summaryCacheKey = (runId: string) => `bulkDrawSummary:${runId}`

export async function cacheBulkDrawSummary(runId: string, data: BulkDrawSummaryData): Promise<void> {
  await rawClient.set(summaryCacheKey(runId), JSON.stringify(data), { EX: SUMMARY_CACHE_TTL_SECONDS })
}

export async function loadBulkDrawSummary(runId: string): Promise<BulkDrawSummaryData | null> {
  const raw = await rawClient.get(summaryCacheKey(runId))
  return raw ? JSON.parse(raw) : null
}
