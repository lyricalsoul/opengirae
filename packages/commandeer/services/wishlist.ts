import { reply, replyPage } from '@girae/common/dbos/messaging'
import { CardsDB } from '@girae/database/cards'
import { DiscotecaDB } from '@girae/database/discoteca'
import { UsersDB } from '@girae/database/users'
import { fill } from '@girae/i18n'
import { repliesFor, repliesIn, type Replies } from '@girae/common/replies'
import type { IncomingCommand, Platform } from '@girae/common/commands/types'
import { generateWishlistImage } from '@girae/common/ditto'
import { escapeMarkdown } from '@girae/common/utilities/markdown'
import { EMOJI, cativeiroEmoji } from '../constants'
import { resolveIdQuantities } from './commandArguments'
import { replyUsage } from './commandText'
import { cardItems, discotecaItems, type ItemKind } from './items'
import { cardLabel, entryLabel } from './labels'

const PAGE_SIZE = 10

interface WishKind {
  items: ItemKind
  list: (userId: number, viewerId: number, page: number) => Promise<{ lines: string[]; total: number; photoUrl?: string }>
  add: (userId: number, ids: number[]) => Promise<number[]>
  remove: (userId: number, ids: number[]) => Promise<number[]>
}

export const cardWishes: WishKind = {
  items: cardItems,
  list: async (userId, viewerId, page) => {
    const { rows, total } = await CardsDB.getWishlist(userId, { limit: PAGE_SIZE, offset: page * PAGE_SIZE, viewerId })
    const pictures = rows.flatMap(c => c.imageUrl ? [{ id: c.id, name: c.name, imageUrl: c.imageUrl }] : [])
    return {
      lines: rows.map(c => `${cardLabel(c)} — _${escapeMarkdown(c.subcategoryName ?? '?')}_${c.viewerOwnedCount > 0 ? ` \`${c.viewerOwnedCount}x\` ${cativeiroEmoji(c.viewerOwnedCount)}` : ''}`),
      total,
      photoUrl: pictures.length > 0 ? (await generateWishlistImage(pictures))?.url : undefined,
    }
  },
  add: CardsDB.addToWishlist,
  remove: CardsDB.removeFromWishlist,
}

export const discotecaWishes: WishKind = {
  items: discotecaItems,
  list: async (userId, viewerId, page) => {
    const { rows, total } = await DiscotecaDB.getWishlist(userId, { limit: PAGE_SIZE, offset: page * PAGE_SIZE, viewerId })
    return { lines: rows.map(e => `${entryLabel(e)} — _${escapeMarkdown(e.artistName)}_${e.ownedCount > 0 ? ` \`${e.ownedCount}x\`` : ''}`), total }
  },
  add: DiscotecaDB.addToWishlist,
  remove: DiscotecaDB.removeFromWishlist,
}

type Owner = NonNullable<Awaited<ReturnType<typeof UsersDB.getUserById>>>

async function renderWishlist(kind: WishKind, owner: Owner, viewerId: number, page: number, { t, pick, pageOf }: Replies) {
  const texts = t.wish[kind.items.what]
  const { lines, total, photoUrl } = await kind.list(owner.id, viewerId, page)
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE))
  const content = `${fill(texts.title, { id: owner.id, name: escapeMarkdown(owner.displayName) })}
${EMOJI.dice} ${fill(pick(texts.count, total), { count: total })}

${lines.join('\n') || texts.empty}

${pageOf(page, totalPages, '', '\n')}${EMOJI.browse} ${texts.howTo}`
  return { content, photoUrl, hasNext: page < totalPages - 1, totalPages }
}

export async function wishlistPage(kind: WishKind, arg: string, page: number, authorId: string, platform: Platform) {
  const [owner, viewer] = await Promise.all([UsersDB.getUserById(parseInt(arg, 10)), UsersDB.getUserByPlatformAccount(platform, authorId)])
  if (!owner || !viewer || !UsersDB.isViewable(viewer.id, owner)) return null
  return renderWishlist(kind, owner, viewer.id, page, await repliesFor(platform, authorId))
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
