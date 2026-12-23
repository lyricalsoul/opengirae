import { replyPage, reply } from '@girae/common/dbos/messaging'
import { UsersDB } from '@girae/database/users'
import { CardsDB } from '@girae/database/cards'
import { fill } from '@girae/i18n'
import { repliesFor, repliesIn, type Replies } from '@girae/common/replies'
import type { IncomingCommand, Platform } from '@girae/common/commands/types'
import { generateWishlistImage } from '@girae/common/ditto'
import { escapeMarkdown } from '@girae/common/utilities/markdown'
import { applyFilters, filterAdviceText, filterButtonsRow, parseFilterArg, buildFilterArg, type FilterDef } from '@girae/common/utilities/pageFilters'
import { EMOJI, cativeiroEmoji } from '../../constants'
import { cardLabel } from '../labels'
import { tradableTexts } from './tradable'

const PAGE_SIZE = 10
const CATEGORY_BUTTONS_PER_ROW = 6

type CardRow = Awaited<ReturnType<typeof CardsDB.getUserCardsByTradable>>[number]

const FILTERS: FilterDef<CardRow>[] = [
  { id: '1', emoji: '🥉', is: 'common', match: c => c.rarityName === 'Comum' },
  { id: '2', emoji: '🥈', is: 'rare', match: c => c.rarityName === 'Raro' },
  { id: '3', emoji: '🥇', is: 'legendary', match: c => c.rarityName === 'Lendário' },
]

// rest is "<userId>" or "<userId>:<categoryId>".
function parseRest(rest: string): { userIdPart: string; selectedCategoryId?: number } {
  const [userIdPart, categoryIdPart] = rest.split(':')
  return { userIdPart: userIdPart!, selectedCategoryId: categoryIdPart ? parseInt(categoryIdPart, 10) : undefined }
}

// the lists of /troco (tradable) and /naotroco
export async function renderTradableList(tradable: boolean, rawArg: string, page: number, say: Replies) {
  const { t, pick, pageOf } = say
  const texts = tradableTexts(say, tradable)
  const { active, rest } = parseFilterArg(rawArg)
  const { userIdPart, selectedCategoryId } = parseRest(rest)
  const target = await UsersDB.getUserById(parseInt(userIdPart, 10))
  if (!target) return null

  const allCards = await CardsDB.getUserCardsByTradable(target.id, tradable)
  const filtered = applyFilters(allCards, FILTERS, active).filter(c => selectedCategoryId === undefined || c.categoryId === selectedCategoryId)
  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE))
  const slice = filtered.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE)

  const rows = slice.length > 0
    ? slice.map(c => `${c.categoryEmoji ?? EMOJI.subcategory} ${cardLabel(c)} \`${c.ownedCount}x\` ${cativeiroEmoji(c.ownedCount)} — _${escapeMarkdown(c.subcategoryName ?? '?')}_`).join('\n')
    : t.tradable.none
  const selectedCategory = selectedCategoryId === undefined ? undefined : allCards.find(c => c.categoryId === selectedCategoryId)
  const categoryAdvice = selectedCategory
    ? `${fill(t.cards.onlyFrom, { category: escapeMarkdown(selectedCategory.categoryName ?? '?'), count: filtered.length })}\n`
    : ''

  const content = `${tradable ? '🔄' : '🔒'} \`${target.id}\`. ${fill(texts.listOf, { name: escapeMarkdown(target.displayName) })}
${EMOJI.dice} ${fill(pick(t.tradable.inList, allCards.length), { count: allCards.length })}
${filterAdviceText(FILTERS, active, filtered.length, 'cards', say)}${categoryAdvice}
${rows}

${pageOf(page, totalPages, '', '\n')}${EMOJI.browse} ${texts.howTo}`

  const pictured = tradable ? slice.flatMap(c => c.imageUrl ? [{ id: c.id, name: c.name, imageUrl: c.imageUrl }] : []) : []
  const image = pictured.length > 0 ? await generateWishlistImage(pictured) : null

  // one button per category on the list; click narrows, click ✅ again clears.
  const categories = [...new Map(allCards.flatMap(c => c.categoryId === null ? [] : [[c.categoryId, c.categoryEmoji ?? EMOJI.subcategory] as const]))]
    .sort(([a], [b]) => a - b)
    .map(([id, emoji]) => ({
      text: selectedCategoryId === id ? '✅' : emoji,
      arg: buildFilterArg(active, selectedCategoryId === id ? userIdPart : `${userIdPart}:${id}`),
      page: 0,
    }))
  const categoryRows = Array.from({ length: Math.ceil(categories.length / CATEGORY_BUTTONS_PER_ROW) }, (_, i) =>
    categories.slice(i * CATEGORY_BUTTONS_PER_ROW, (i + 1) * CATEGORY_BUTTONS_PER_ROW))

  return {
    content,
    photoUrl: image?.url,
    hasNext: page < totalPages - 1,
    totalPages,
    extraRows: [filterButtonsRow(FILTERS, active, rest), ...categoryRows],
  }
}

// /troco and /naotroco on their own: the author's list, or that of whoever they replied to
export async function replyTradableList(ctx: IncomingCommand, viewer: { id: number }, tradable: boolean) {
  const say = repliesIn(ctx.locale)
  let target = viewer
  const replyToId = ctx.message.replyTo?.author.id
  if (replyToId) {
    const replyTarget = await UsersDB.getUserByPlatformAccount(ctx.message.platform, replyToId)
    if (!replyTarget || !UsersDB.isViewable(viewer.id, replyTarget)) {
      await reply(ctx, replyTarget ? say.t.tradable.private : say.t.cards.link.neverUsed)
      return
    }
    target = replyTarget
  }

  const arg = buildFilterArg([], String(target.id))
  const page = await renderTradableList(tradable, arg, 0, say)
  if (page) await replyPage(ctx, tradable ? 'troco' : 'naotroco', arg, page)
}

// the body of both @Page handlers
export async function tradableListPage(tradable: boolean, arg: string, page: number, authorId: string, platform: Platform) {
  const [target, viewer] = await Promise.all([
    UsersDB.getUserById(parseInt(parseFilterArg(arg).rest, 10)),
    UsersDB.getUserByPlatformAccount(platform, authorId),
  ])
  if (!target || !viewer || !UsersDB.isViewable(viewer.id, target)) return null
  return renderTradableList(tradable, arg, page, await repliesFor(platform, authorId))
}
