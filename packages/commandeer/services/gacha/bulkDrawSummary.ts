import type { BulkDrawResult, GachaLogic } from '@girae/database/gacha'
import { reply, replyPage } from '@girae/common/dbos/messaging'
import type { IncomingCommand } from '@girae/common/commands/types'
import { emitCardsNew, emitDiscoNew } from '../../loaders/hooks'
import { wantedLine } from '../cards/wanted'
import { generateWishlistImage } from '@girae/common/ditto'
import { escapeMarkdown } from '@girae/common/utilities/markdown'
import { rawClient } from '@girae/common/queue'
import { fill, type Locale } from '@girae/i18n'
import { repliesIn, type Replies } from '@girae/common/replies'

const PAGE_SIZE = 10
const SUMMARY_CACHE_TTL_SECONDS = 10 * 60

const line = (r: BulkDrawResult) =>
  `${r.card.rarityEmoji} \`${r.card.id}\`. **${escapeMarkdown(r.card.name)}** ${r.categoryEmoji} _${escapeMarkdown(r.subcategoryName)}_${r.isFromFavorite ? ' 💝' : ''}`

export const completionLines = ({ t }: Replies, completed: { subcategoryName: string }[]) =>
  completed.map(c => fill(t.common.collectionCompleted, { name: escapeMarkdown(c.subcategoryName) })).join('\n')

const byRarity = (a: BulkDrawResult, b: BulkDrawResult) => a.card.rarityWeight - b.card.rarityWeight

interface BulkDrawSummaryData {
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
    .map(r => ({ id: r.card.id, name: r.card.name, imageUrl: r.card.imageUrl!, square: !!r.entryType }))
  const image = dittoCards.length > 0 ? await generateWishlistImage(dittoCards) : null

  return { header, ordered, photoUrl: image?.url, locale }
}

export function renderBulkDrawSummaryPage(data: BulkDrawSummaryData, page: number) {
  const totalPages = Math.max(1, Math.ceil(data.ordered.length / PAGE_SIZE))
  const slice = data.ordered.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE)
  const content = data.ordered.length === 0
    ? data.header
    : `${data.header}\n\n${slice.map(line).join('\n')}${repliesIn(data.locale).pageOf(page, totalPages, '\n\n')}`

  return { content, photoUrl: data.photoUrl, hasNext: page < totalPages - 1, totalPages }
}

const summaryCacheKey = (runId: string) => `bulkDrawSummary:${runId}`

async function cacheBulkDrawSummary(runId: string, data: BulkDrawSummaryData): Promise<void> {
  await rawClient.set(summaryCacheKey(runId), JSON.stringify(data), { EX: SUMMARY_CACHE_TTL_SECONDS })
}

async function loadBulkDrawSummary(runId: string): Promise<BulkDrawSummaryData | null> {
  const raw = await rawClient.get(summaryCacheKey(runId))
  return raw ? JSON.parse(raw) : null
}

// what /girar all and /girarauto do once the cards are drawn: the summary, its pages and the hooks
export async function sendBulkDraws(
  ctx: IncomingCommand, handler: string, userId: number,
  { draws, countsByCard, countsByEntry }: Awaited<ReturnType<typeof GachaLogic.runBulkDraws>>, opts: { splitFavorites: boolean },
): Promise<void> {
  const say = repliesIn(ctx.locale)
  const summary = await buildBulkDrawSummary(draws, say, opts)
  if (draws.length === 0) {
    await reply(ctx, summary.header)
    return
  }

  const runId = ctx.workflowIDToBeAssigned
  await cacheBulkDrawSummary(runId, summary)

  const completed = completionLines(say, countsByCard.flatMap(c => c.completedSubcategories ?? []))
  const wanted = await wantedLine(say, userId, draws.filter(d => !d.entryType).map(d => d.card))
  const page = renderBulkDrawSummaryPage(summary, 0)
  await replyPage(ctx, handler, runId, { ...page, content: [page.content, completed, wanted].filter(Boolean).join('\n\n') })

  const { author, platform } = ctx.message
  await emitCardsNew(userId, author.id, author.name, platform, countsByCard)
  await emitDiscoNew(userId, author.id, author.name, platform, countsByEntry)
}

export async function bulkDrawPage(runId: string, page: number) {
  const summary = await loadBulkDrawSummary(runId)
  return summary && renderBulkDrawSummaryPage(summary, page)
}
