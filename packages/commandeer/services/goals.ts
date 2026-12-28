import { reply, replyPage } from '@girae/common/dbos/messaging'
import type { IncomingCommand, Platform } from '@girae/common/commands/types'
import { escapeMarkdown } from '@girae/common/utilities/markdown'
import { repliesIn, type Replies } from '@girae/common/replies'
import { CardsDB } from '@girae/database/cards'
import { DiscotecaDB } from '@girae/database/discoteca'
import { UsersDB } from '@girae/database/users'
import { fill, type Locale } from '@girae/i18n'
import { EMOJI } from '../constants'
import { resolveDiscotecaSubcategoryByIdOrName, resolveSubcategoryByIdOrName, toId, type ParseOutcome } from './commandArguments'
import { replyUsage } from './commandText'
import { confirmByAuthor } from './prompts'

const MAX_IDS = 50
const PAGE_SIZE = 10
const CLEAR_WORDS = ['limpar', 'clear', 'clean']
// caption cap is 1024 chars - same overflow guard as cts.ts
const MAX_CONTENT_LENGTH_FOR_PHOTO = 950

// what /girarauto prefers: collections of cards (/quero) or genres of the discoteca (/favgenero)
interface GoalKind {
  what: 'cards' | 'disco'
  // the command, which is also its page handler
  name: 'quero' | 'favgenero'
  resolve: (raw: string, locale?: Locale) => Promise<ParseOutcome>
  list: (userId: number, page: { limit: number; offset: number }) => Promise<{ rows: { id: number; name: string; emoji: string; imageUrl: string | null }[]; total: number }>
  byIds: (ids: number[]) => Promise<{ id: number; name: string }[]>
  mine: (userId: number) => Promise<number[]>
  add: (userId: number, ids: number[]) => Promise<void>
  remove: (userId: number, ids: number[]) => Promise<void>
}

export const collectionGoals: GoalKind = {
  what: 'cards',
  name: 'quero',
  resolve: resolveSubcategoryByIdOrName,
  list: async (userId, page) => {
    const { rows, total } = await CardsDB.getGoals(userId, page)
    return { rows: rows.map(r => ({ id: r.subcategoryId, name: r.subcategoryName, emoji: r.categoryEmoji, imageUrl: r.imageUrl })), total }
  },
  byIds: ids => CardsDB.getSubcategoriesByIds(ids),
  mine: async userId => (await CardsDB.getGoalSubcategoryIdsForUser(userId)).map(g => g.subcategoryId),
  add: CardsDB.addToGoals,
  remove: CardsDB.removeFromGoals,
}

export const genreGoals: GoalKind = {
  what: 'disco',
  name: 'favgenero',
  resolve: resolveDiscotecaSubcategoryByIdOrName,
  list: DiscotecaDB.getGoals,
  byIds: DiscotecaDB.getSubcategoriesByIds,
  mine: DiscotecaDB.getGoalIds,
  add: DiscotecaDB.addToGoals,
  remove: DiscotecaDB.removeFromGoals,
}

export async function goalsPage(kind: GoalKind, page: number, viewerPlatformId: string, platform: Platform, { t, pageOf }: Replies) {
  const texts = t.quero[kind.what]
  const viewer = await UsersDB.getUserByPlatformAccount(platform, viewerPlatformId)
  if (!viewer) return null

  const { rows, total } = await kind.list(viewer.id, { limit: PAGE_SIZE, offset: page * PAGE_SIZE })
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE))
  const lines = rows.map(r => `${r.emoji} \`${r.id}\`. **${escapeMarkdown(r.name)}**`).join('\n') || texts.empty
  const content = `${EMOJI.goal} ${texts.title}\n\n${lines}\n\n${pageOf(page, totalPages, '', '\n')}${EMOJI.browse} ${texts.howTo}`

  let photoUrl: string | undefined
  if (content.length <= MAX_CONTENT_LENGTH_FOR_PHOTO) {
    // first-ever favorite's banner, stable across page clicks
    const first = page === 0 ? rows[0] : (await kind.list(viewer.id, { limit: 1, offset: 0 })).rows[0]
    photoUrl = first?.imageUrl ?? undefined
  }
  return { content, photoUrl, hasNext: page < totalPages - 1, totalPages }
}

async function clearGoals(ctx: IncomingCommand, kind: GoalKind, userId: number) {
  const { t, pick } = repliesIn(ctx.locale)
  const texts = t.quero[kind.what].clear
  const ids = await kind.mine(userId)
  if (ids.length === 0) {
    await reply(ctx, texts.empty)
    return
  }
  if (!await confirmByAuthor(ctx, `${kind.name}:clear`, { content: fill(pick(texts.ask, ids.length), { count: ids.length }), danger: true })) return
  await kind.remove(userId, ids)
  await reply(ctx, texts.done)
}

// the body of /quero and /favgenero: with nothing it lists, with "limpar" it empties the list, otherwise it switches each one on or off.
// the question before emptying needs both to be workflows
export async function goalsCommand(ctx: IncomingCommand, kind: GoalKind) {
  const say = repliesIn(ctx.locale)
  const texts = say.t.quero[kind.what]
  const { platform, author } = ctx.message
  const user = await UsersDB.getUserByPlatformAccount(platform, author.id)
  if (!user) return

  const raw = ctx.args.join(' ').trim()
  if (!raw) {
    const page = await goalsPage(kind, 0, author.id, platform, say)
    if (page) await replyPage(ctx, kind.name, '', page)
    return
  }

  if (CLEAR_WORDS.includes(raw.toLowerCase())) {
    await clearGoals(ctx, kind, user.id)
    return
  }

  const tokens = raw.split(/\s+/)
  const single = tokens.length === 1 || !tokens.every(token => /^\d+$/.test(token))
  let found: { id: number; name: string }[]
  if (single) {
    const outcome = await kind.resolve(raw, ctx.locale)
    if (!outcome.ok) {
      await (outcome.message ? reply(ctx, outcome.message) : replyUsage(ctx, kind))
      return
    }
    found = [outcome.value as { id: number; name: string }]
  } else {
    if (tokens.length > MAX_IDS) {
      await reply(ctx, fill(texts.tooMany, { max: MAX_IDS }))
      return
    }
    const ids = [...new Set(tokens.map(toId))]
    const byId = new Map((await kind.byIds(ids)).map(f => [f.id, f]))
    const missing = ids.filter(id => !byId.has(id))
    if (missing.length > 0) {
      await reply(ctx, fill(texts.notFound, { ids: missing.map(id => `\`${id}\``).join(', ') }))
      return
    }
    found = ids.map(id => byId.get(id)!)
  }

  const mine = new Set(await kind.mine(user.id))
  const removed = found.filter(f => mine.has(f.id))
  const added = found.filter(f => !mine.has(f.id))
  await Promise.all([kind.remove(user.id, removed.map(f => f.id)), kind.add(user.id, added.map(f => f.id))])

  if (single) {
    const name = escapeMarkdown(found[0]!.name)
    await reply(ctx, added.length > 0 ? `${EMOJI.goal} ${fill(texts.added, { name })}` : `💔 ${fill(texts.removed, { name })}`)
    return
  }
  const section = (title: string, list: typeof found) => list.length > 0 ? [`${title}\n${list.map(f => `\`${f.id}\`. **${escapeMarkdown(f.name)}**`).join('\n')}`] : []
  await reply(ctx, [...section(`${EMOJI.goal} ${texts.addedList}`, added), ...section(`💔 ${texts.removedList}`, removed)].join('\n\n'))
}
