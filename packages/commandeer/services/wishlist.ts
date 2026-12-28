import { reply, replyPage } from '@girae/common/dbos/messaging'
import { CardsDB } from '@girae/database/cards'
import { DiscotecaDB } from '@girae/database/discoteca'
import { UsersDB } from '@girae/database/users'
import { fill } from '@girae/i18n'
import { repliesFor, repliesIn, type Replies } from '@girae/common/replies'
import type { IncomingCommand, Platform } from '@girae/common/commands/types'
import { generateWishlistImage } from '@girae/common/ditto'
import { escapeMarkdown } from '@girae/common/utilities/markdown'
import { EMOJI } from '../constants'
import { resolveIdQuantities } from './commandArguments'
import { categoryButtonRows } from './categoryButtons'
import { replyUsage } from './commandText'
import { cardItems, discotecaItems, type ItemKind } from './items'
import { cardLine, entryLine } from './labels'

const PAGE_SIZE = 10

interface WishKind {
  items: ItemKind
  // total is what is shown, which one category makes smaller than the whole list
  list: (userId: number, viewerId: number, page: number, categoryId?: number, owned?: boolean) => Promise<{ ids: number[]; lines: string[]; total: number; photoUrl?: string }>
  // how many of the list its owner already has
  countOwned: (userId: number) => Promise<number>
  categories?: typeof CardsDB.getWishlistCategories
  add: (userId: number, ids: number[]) => Promise<number[]>
  remove: (userId: number, ids: number[]) => Promise<number[]>
}

export async function pictureOf(rows: { id: number; name: string; imageUrl: string | null }[], square: boolean, colors?: [string, string]) {
  const pictures = rows.flatMap(({ id, name, imageUrl }) => imageUrl ? [{ id, name, imageUrl, square }] : [])
  return pictures.length > 0 ? (await generateWishlistImage(pictures, colors))?.url : undefined
}

export const cardWishes: WishKind = {
  items: cardItems,
  list: async (userId, viewerId, page, categoryId, owned) => {
    const { rows, total } = await CardsDB.getWishlist(userId, { categoryId, owned, limit: PAGE_SIZE, offset: page * PAGE_SIZE, viewerId })
    return {
      ids: rows.map(c => c.id),
      lines: rows.map(c => cardLine(c, c.viewerOwnedCount)),
      total,
      photoUrl: await pictureOf(rows, false),
    }
  },
  countOwned: async userId => (await CardsDB.getWishlist(userId, { owned: true, limit: 0 })).total,
  categories: CardsDB.getWishlistCategories,
  add: CardsDB.addToWishlist,
  remove: CardsDB.removeFromWishlist,
}

export const discotecaWishes: WishKind = {
  items: discotecaItems,
  list: async (userId, viewerId, page, _categoryId, owned) => {
    const { rows, total } = await DiscotecaDB.getWishlist(userId, { owned, limit: PAGE_SIZE, offset: page * PAGE_SIZE, viewerId })
    return { ids: rows.map(e => e.id), lines: rows.map(e => entryLine(e, e.ownedCount)), total, photoUrl: await pictureOf(rows, true) }
  },
  countOwned: async userId => (await DiscotecaDB.getWishlist(userId, { owned: true, limit: 0 })).total,
  add: DiscotecaDB.addToWishlist,
  remove: DiscotecaDB.removeFromWishlist,
}

type Owner = NonNullable<Awaited<ReturnType<typeof UsersDB.getUserById>>>

async function renderWishlist(kind: WishKind, owner: Owner, viewerId: number, page: number, { t, pick, pageOf }: Replies, categoryId?: number, onlyOwned = false) {
  const texts = t.wish[kind.items.what]
  // the way to clean a list up, so only its owner gets it
  const mine = owner.id === viewerId
  const owned = mine && onlyOwned
  const [{ ids, lines, total, photoUrl }, categories = [], ownedCount] = await Promise.all([
    kind.list(owner.id, viewerId, page, owned ? undefined : categoryId, owned), kind.categories?.(owner.id), mine ? kind.countOwned(owner.id) : 0])
  const open = categories.find(c => c.categoryId === categoryId)
  const listed = categoryId ? categories.reduce((sum, c) => sum + c.count, 0) : total
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE))
  if (owned) {
    const remove = ids.length ? `\n\n${fill(t.wish.owned.remove, { command: `/${kind.items.what === 'cards' ? 'wish' : 'wishdisco'} ${ids.join(' ')}` })}` : ''
    return {
      content: `${fill(texts.title, { id: owner.id, name: escapeMarkdown(owner.displayName) })}\n${fill(pick(t.wish.owned.count, total), { count: total })}\n\n${lines.join('\n') || t.wish.owned.empty}${remove}${pageOf(page, totalPages, '\n\n')}`,
      photoUrl, hasNext: page < totalPages - 1, totalPages, extraRows: [[{ text: t.wish.owned.back, arg: String(owner.id), page: 0 }]],
    }
  }
  const content = `${fill(texts.title, { id: owner.id, name: escapeMarkdown(owner.displayName) })}
${EMOJI.dice} ${fill(pick(texts.count, listed), { count: listed })}
${open ? `${fill(t.cards.onlyFrom, { category: escapeMarkdown(open.categoryName ?? '?'), count: total })}\n` : ''}
${lines.join('\n') || texts.empty}

${pageOf(page, totalPages, '', '\n')}${EMOJI.browse} ${texts.howTo}`
  const extraRows = categoryId || categories.filter(c => c.categoryId).length > 1
    ? categoryButtonRows(categories, categoryId, id => id ? `${owner.id}:${id}` : String(owner.id))
    : []
  if (ownedCount > 0) extraRows.push([{ text: fill(t.wish.owned.button, { count: ownedCount }), arg: `${owner.id}:owned`, page: 0 }])
  return { content, photoUrl, hasNext: page < totalPages - 1, totalPages, extraRows }
}

// arg is "<userId>", "<userId>:<categoryId>" or "<userId>:owned"
export async function wishlistPage(kind: WishKind, arg: string, page: number, authorId: string, platform: Platform) {
  const [ownerId, only] = arg.split(':')
  const [owner, viewer] = await Promise.all([UsersDB.getUserById(Number(ownerId)), UsersDB.getUserByPlatformAccount(platform, authorId)])
  if (!owner || !viewer || !UsersDB.isViewable(viewer.id, owner)) return null
  return renderWishlist(kind, owner, viewer.id, page, await repliesFor(platform, authorId), Number(only) || undefined, only === 'owned')
}

export async function replyChanges(ctx: IncomingCommand, items: ItemKind, added: number[], removed: number[], note = '') {
  const { t } = repliesIn(ctx.locale)
  const labels = new Map((await items.byIds([...added, ...removed])).map(i => [i.id, i]))
  if (added.length + removed.length === 1 && !note) {
    const item = labels.get(added[0] ?? removed[0]!)
    await reply(ctx, fill(added.length ? t.wish.added : t.wish.removed, { name: escapeMarkdown(item?.name ?? '?') }))
    return
  }
  const section = (title: string, ids: number[]) => ids.length ? `${title}\n${ids.map(id => labels.get(id)?.label ?? `\`${id}\``).join('\n')}` : ''
  await reply(ctx, [section(t.wish.addedMany, added), section(t.wish.removedMany, removed), note].filter(Boolean).join('\n\n'))
}

// the body of /wish and /wishdisco: a list with no arguments, otherwise each item goes on the list or comes off it
export async function wish(ctx: IncomingCommand, kind: WishKind, info: { name: string; usage?: string }): Promise<void> {
  const { platform, author, replyTo } = ctx.message
  const say = repliesIn(ctx.locale)
  const { t } = say
  const viewer = await UsersDB.getUserByPlatformAccount(platform, author.id)
  if (!viewer) return

  const raw = ctx.args.join(' ').trim()
  if (replyTo || !raw) {
    const owner = replyTo ? await UsersDB.getUserByPlatformAccount(platform, replyTo.author.id) : viewer
    if (!owner || !UsersDB.isViewable(viewer.id, owner)) {
      await reply(ctx, owner ? t.wish.private : t.common.targetNeverUsed)
      return
    }
    await replyPage(ctx, info.name, String(owner.id), await renderWishlist(kind, owner, viewer.id, 0, say))
    return
  }

  const picked = await resolveIdQuantities(raw, kind.items.resolve, ctx.locale)
  if (!picked.ok) {
    if (picked.message) await reply(ctx, picked.message)
    else await replyUsage(ctx, info)
    return
  }
  const ids = [...picked.quantities.keys()]
  const known = new Set((await kind.items.byIds(ids)).map(i => i.id))
  const unknown = ids.filter(id => !known.has(id))
  if (unknown.length > 0) {
    await reply(ctx, fill(t.wish.unknownIds, { ids: unknown.map(id => `\`${id}\``).join(', ') }))
    return
  }
  const removed = await kind.remove(viewer.id, ids)
  const added = await kind.add(viewer.id, ids.filter(id => !removed.includes(id)))
  await replyChanges(ctx, kind.items, added, removed)
}
