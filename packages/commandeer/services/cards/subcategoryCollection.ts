import { replyPage, type PageView } from '@girae/common/dbos/messaging'
import { repliesIn, type Replies } from '@girae/common/replies'
import { escapeMarkdown } from '@girae/common/utilities/markdown'
import { fill } from '@girae/i18n'
import { EMOJI, cativeiroEmoji } from '../../constants'
import { cardLabel } from '../labels'
import { attemptSubcategoryCompletionReward } from './collectionCompletion'
import type { IncomingCommand, Platform } from '@girae/common/commands/types'
import { EventsDB } from '@girae/database/events'
import { CardsDB } from '@girae/database/cards'
import { UsersDB } from '@girae/database/users'
import { buildFilterArg, filterAdviceText, parseFilterArg, type FilterDef } from '@girae/common/utilities/pageFilters'

export type CardRow = Awaited<ReturnType<typeof CardsDB.getCardsInSubcategoryForUserFiltered>>[number]

export const FILTERS: FilterDef<CardRow>[] = [
  { id: '1', emoji: '☀', is: 'owned', match: c => c.ownedCount > 0 },
  { id: '2', emoji: '🌙', is: 'missing', match: c => c.ownedCount === 0 },
  { id: '3', emoji: '🥉', is: 'common', match: c => c.rarityName === 'Comum' },
  { id: '4', emoji: '🥈', is: 'rare', match: c => c.rarityName === 'Raro' },
  { id: '5', emoji: '🥇', is: 'legendary', match: c => c.rarityName === 'Lendário' },
  { id: '6', emoji: '🔁', is: 'duplicates', match: c => c.ownedCount > 1 },
]

const RARITY_NAME_BY_FILTER_ID: Record<string, string> = { '3': 'Comum', '4': 'Raro', '5': 'Lendário' }

export async function loadSubcategoryCollection(rawArg: string, viewerTelegramId: string, platform: Platform, page: number, pageSize: number, withEvents = false) {
  const { active, rest } = parseFilterArg(rawArg)
  const subcategoryId = parseInt(rest, 10)

  const subcategory = await CardsDB.getSubcategory(subcategoryId)
  if (!subcategory) return null

  const [category, viewer] = await Promise.all([
    CardsDB.getCategory(subcategory.categoryId),
    UsersDB.getUserByPlatformAccount(platform, viewerTelegramId),
  ])
  if (!viewer) return { subcategory, category, rows: [] as CardRow[], events: [], totalCards: 0, userOwnedCards: 0, pct: 0, filteredTotal: 0, active, rest }

  const ownedActive = active.includes('1')
  const missingActive = active.includes('2')
  const rarityFilterIds = ['3', '4', '5'].filter(id => active.includes(id))
  const duplicatesOnly = active.includes('6')
  // a card you don't own can't be a duplicate - same contradiction shape as owned+missing together
  const impossible = (ownedActive && missingActive) || rarityFilterIds.length > 1 || (duplicatesOnly && missingActive)

  const ownedFilter = ownedActive ? 'owned' as const : missingActive ? 'missing' as const : undefined
  const rarityName = rarityFilterIds[0] ? RARITY_NAME_BY_FILTER_ID[rarityFilterIds[0]] : undefined

  const filters = { ownedFilter, rarityName, duplicatesOnly }
  const cardsOf = async (ids: number | number[], limit: number, offset: number) =>
    impossible || limit <= 0 ? [] : CardsDB.getCardsInSubcategoryForUserFiltered(ids, viewer.id, { ...filters, limit, offset })
  const [stats, rows, shown] = await Promise.all([
    CardsDB.getSubcategoryStats(subcategoryId, viewer.id, filters),
    cardsOf(subcategoryId, pageSize, page * pageSize),
    withEvents ? EventsDB.getShownIn(subcategoryId) : [],
  ])

  // the cards of events come after its own, on the same pages, and don't count towards the collection
  const eventStats = await Promise.all(shown.map(e => CardsDB.getSubcategoryStats(e.subcategoryIds, viewer.id, filters)))
  const eventRows = shown.length === 0 ? [] : await cardsOf(shown.flatMap(e => e.subcategoryIds), pageSize - rows.length, Math.max(0, page * pageSize - stats.filteredTotal))
  const events = shown.map((e, i) => ({ ...e, ...eventStats[i]!, rows: eventRows.filter(r => r.categoryId === e.id) })).filter(e => e.rows.length > 0)

  return {
    subcategory, category, rows,
    totalCards: stats.total,
    userOwnedCards: stats.owned,
    pct: stats.total > 0 ? Math.round((stats.owned / stats.total) * 100) : 0,
    filteredTotal: impossible ? 0 : eventStats.reduce((sum, s) => sum + s.filteredTotal, stats.filteredTotal),
    events,
    active, rest,
  }
}

type Loaded = NonNullable<Awaited<ReturnType<typeof loadSubcategoryCollection>>>

// a card in the user's own /leilao is out of userCards but still counts as theirs, and gets a mark instead of the
// "not owned" emoji - see CardsDB.getSubcategoryStats/getCardsInSubcategoryForUserFiltered
export function collectionCard(c: CardRow): string {
  const count = c.ownedCount + (c.inAuction ? 1 : 0)
  const owned = `\`${count}x\`${c.inAuction ? ` ${EMOJI.inAuction}` : ''}`
  return `${cardLabel(c)} ${cativeiroEmoji(count)}${count > 0 ? owned : c.categoryEmoji}`
}

export function collectionHeader({ subcategory, category, totalCards, userOwnedCards, pct, filteredTotal, active }: Loaded, say: Replies): string {
  const { collection } = say.t
  return `${category?.emoji ?? EMOJI.subcategory} \`${subcategory.id}\`. **${escapeMarkdown(subcategory.name)}**
${EMOJI.dice} ${fill(collection.total, { total: totalCards, owned: userOwnedCards })}
${EMOJI.progress} ${fill(collection.progress, { percent: pct })}
${filterAdviceText(FILTERS, active, filteredTotal, 'cards', say)}`
}

export const eventCards = ({ events }: Loaded, { t }: Replies) => events.map(e =>
  `${e.emoji} **${escapeMarkdown(e.name)}** ${fill(t.collection.eventCards, { owned: e.owned, total: e.total })}\n${e.rows.map(collectionCard).join('\n')}`)

type RenderPage = (arg: string, page: number, viewerPlatformId: string, platform: Platform, say: Replies) => Promise<PageView | null>

// the body of /clc and /clcimg
export async function showCollection(ctx: IncomingCommand, handler: string, subcategoryId: number, renderPage: RenderPage): Promise<void> {
  const { author, platform } = ctx.message
  const arg = buildFilterArg([], String(subcategoryId))
  const page = await renderPage(arg, 0, author.id, platform, repliesIn(ctx.locale))
  if (!page) return
  await replyPage(ctx, handler, arg, page)

  // backfill for a subcategory completed before the reward existed - idempotent, safe on every view.
  const viewer = await UsersDB.getUserByPlatformAccount(platform, author.id)
  if (viewer) await attemptSubcategoryCompletionReward(viewer.id, subcategoryId, author.id, author.name, platform)
}
