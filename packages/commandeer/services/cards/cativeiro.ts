import { CardsDB, type CativeiroTarget } from '@girae/database/cards'
import { DiscotecaDB } from '@girae/database/discoteca'
import { UsersDB } from '@girae/database/users'
import { generateWishlistImage } from '@girae/common/ditto'
import { reply } from '@girae/common/dbos/messaging'
import { uploadQueue } from '@girae/common/queue'
import { repliesIn, type Replies } from '@girae/common/replies'
import type { IncomingCommand, Platform } from '@girae/common/commands/types'
import { resolveDisplayEmoji } from '@girae/common/utilities/customEmoji'
import { escapeMarkdown } from '@girae/common/utilities/markdown'
import { fill } from '@girae/i18n'
import { cativeiroEmoji } from '../../constants'
import { cardLabel } from '../labels'

export const MAX_UPLOAD_BYTES = 20 * 1024 * 1024
const PAGE_SIZE = 10

// matches RESPONSE_JOB_OPTIONS' retry convention (packages/common/dbos/messaging.ts) - a transient
// CDN/S3 blip shouldn't silently drop a submission.
const UPLOAD_JOB_OPTIONS = { attempts: 3, backoff: { type: 'exponential', delay: 1000 } } as const

export interface Customizable { id: number; name: string; rarityEmoji: string; cativeiroThreshold: number; type?: 'album' | 'single' }

interface EligibleRow {
  id: number; name: string; rarityEmoji: string; ownedCount: number
  imageUrl: string | null; customMediaUrl: string | null; customEmoji: string | null
  // the collection of a card, the artist of an album or single
  subtitle: string | null
}

// what customizing a card and an album or single do differently
export interface CativeiroKind {
  what: 'cards' | 'disco'
  staffName: string
  target: (id: number) => CativeiroTarget
  find: (id: number) => Promise<Customizable | undefined>
  owned: (userId: number, id: number) => Promise<{ count: number } | undefined>
  setEmoji: (userId: number, id: number, emoji: string) => Promise<{ ok: boolean }>
  clearEmoji: (userId: number, id: number) => Promise<{ ok: boolean }>
  eligible: (userId: number, page: { limit: number; offset: number }) => Promise<{ rows: EligibleRow[]; total: number }>
}

export const cardCativeiro: CativeiroKind = {
  what: 'cards',
  staffName: 'o card',
  target: cardId => ({ cardId }),
  find: CardsDB.getCardWithDetails,
  owned: CardsDB.getUserCard,
  setEmoji: CardsDB.setUserCardCustomEmoji,
  clearEmoji: CardsDB.clearUserCardCustomEmoji,
  eligible: async (userId, page) => {
    const { rows, total } = await CardsDB.getCativeiroEligibleCards(userId, page)
    return { rows: rows.map(r => ({ ...r, subtitle: r.subcategoryName })), total }
  },
}

export const discoCativeiro: CativeiroKind = {
  what: 'disco',
  staffName: 'o álbum',
  target: entryId => ({ entryId }),
  find: DiscotecaDB.getEntryWithDetails,
  owned: DiscotecaDB.getUserDiscoteca,
  setEmoji: DiscotecaDB.setCustomEmoji,
  clearEmoji: DiscotecaDB.clearCustomEmoji,
  eligible: async (userId, page) => {
    const { rows, total } = await DiscotecaDB.getCativeiroEligibleEntries(userId, page)
    return { rows: rows.map(r => ({ ...r, subtitle: r.artistName })), total }
  },
}

// which kind a photo waiting for review is for, and how its item is written
export async function submissionItem({ cardId, entryId }: { cardId?: number | null; entryId?: number | null }) {
  const kind = cardId ? cardCativeiro : discoCativeiro
  const id = (cardId ?? entryId)!
  const item = await kind.find(id)
  return { kind, id, name: item ? `${item.rarityEmoji} ${item.name}` : String(id), label: item ? cardLabel(item) : `\`${id}\`` }
}

export const cativeiroEligibilityGuard = (kind: CativeiroKind) => async (item: Customizable, ctx: IncomingCommand): Promise<boolean | string> => {
  const user = await UsersDB.getUserByPlatformAccount(ctx.message.platform, ctx.message.author.id)
  if (!user) return false

  const owned = await kind.owned(user.id, item.id)
  if (!owned || owned.count < item.cativeiroThreshold) return repliesIn(ctx.locale).t.cativeiro[kind.what].notEligible
  return true
}

export function isVideoLike(source: { isVideo?: boolean; isAnimatedPhoto?: boolean } | undefined): boolean {
  return !!source?.isVideo || !!source?.isAnimatedPhoto
}

const EMOJI_ONLY_REGEX = /^[\p{Extended_Pictographic}\p{Regional_Indicator}‍️]+$/u

export function isEmojiOnly(str: string): boolean {
  return EMOJI_ONLY_REGEX.test(str.trim())
}

// /u is required: 🥇🥈🥉 share a UTF-16 high surrogate with unrelated emoji (e.g. 🪵).
const RARITY_EMOJI_REGEX = /[🥉🥈🥇]/u

export function containsRarityEmoji(str: string): boolean {
  return RARITY_EMOJI_REGEX.test(str)
}

export function validateCustomEmoji(value: string, ctx?: IncomingCommand): boolean | string {
  if (containsRarityEmoji(value)) return repliesIn(ctx?.locale).t.cativeiro.rarityEmoji
  return true
}

// the body of /upload and /uploaddisco
export async function uploadMedia(ctx: IncomingCommand, kind: CativeiroKind, item?: Customizable) {
  const { t } = repliesIn(ctx.locale)
  const texts = t.cativeiro[kind.what]
  if (!item) {
    await reply(ctx, texts.howToUpload)
    return
  }

  const source = ctx.message.photoUrl ? ctx.message : ctx.message.replyTo

  // TODO: once the new file system is in place, MAX_UPLOAD should go to 50MB and the string above needs to change
  if ((source?.fileSizeBytes ?? 0) > MAX_UPLOAD_BYTES) {
    await reply(ctx, t.cativeiro.tooBig)
    return
  }
  if (!source?.photoUrl) {
    await reply(ctx, t.cativeiro.noMedia)
    return
  }

  const { platform, author, chat } = ctx.message
  const user = await UsersDB.getUserByPlatformAccount(platform, author.id)
  if (!user) return
  if (await CardsDB.getPendingCativeiroSubmissionForUser(user.id, kind.target(item.id))) {
    await reply(ctx, fill(t.cativeiro.alreadyWaiting, { item: cardLabel(item) }))
    return
  }

  await uploadQueue.add('processUpload', {
    userId: user.id,
    ...kind.target(item.id),
    photoUrl: source.photoUrl,
    isVideo: isVideoLike(source),
    ctx: { platform, authorId: author.id, authorName: author.name, chatId: chat.id, threadId: chat.threadId },
  }, UPLOAD_JOB_OPTIONS)

  await reply(ctx, fill(texts.received, { item: cardLabel(item) }))
}

// the body of /emojicard and /emojidisco. null takes the emoji away
export async function changeEmoji(ctx: IncomingCommand, kind: CativeiroKind, item: Customizable, emoji: string | null) {
  const { t } = repliesIn(ctx.locale)
  const texts = t.cativeiro[kind.what]
  const user = await UsersDB.getUserByPlatformAccount(ctx.message.platform, ctx.message.author.id)
  if (!user) return

  const name = `\`${item.id}\`. **${escapeMarkdown(item.name)}**`
  if (emoji === null) {
    const { ok } = await kind.clearEmoji(user.id, item.id)
    await reply(ctx, ok ? fill(t.cativeiro.emojiRemoved, { item: name }) : texts.notOwned)
    return
  }
  const { ok } = await kind.setEmoji(user.id, item.id, emoji.trim())
  await reply(ctx, ok ? fill(texts.emojiDone, { item: `${emoji.trim()} ${name}` }) : texts.lostCopies)
}

// the list of /cativeiros and /cativeirosdisco
export async function cativeirosPage(kind: CativeiroKind, viewerId: number, page: number, platform: Platform, { t, pick, pageOf }: Replies) {
  const texts = t.cativeiro[kind.what]
  const viewer = await UsersDB.getUserById(viewerId)
  if (!viewer) return null

  const { rows, total } = await kind.eligible(viewer.id, { limit: PAGE_SIZE, offset: page * PAGE_SIZE })
  if (total === 0) return { content: texts.none, photoUrl: undefined, hasNext: false, totalPages: 1 }
  const totalPages = Math.ceil(total / PAGE_SIZE)

  const lines = rows.map(r => {
    const emoji = resolveDisplayEmoji(r.customEmoji, r.rarityEmoji, platform === 'telegram')
    return `${emoji} \`${r.id}\`. **${escapeMarkdown(r.name)}** \`${r.ownedCount}x\`${r.subtitle ? ` ${cativeiroEmoji(r.ownedCount)} — _${escapeMarkdown(r.subtitle)}_` : ''}`
  }).join('\n')

  const content = `👤 \`${viewer.id}\`. ${fill(texts.of, { name: escapeMarkdown(viewer.displayName) })}
👑 ${fill(pick(t.cativeiro.active, total), { count: total })}

${lines}

${texts.useUpload}${pageOf(page, totalPages, '\n\n')}`

  const pictures = rows.flatMap(r => {
    const imageUrl = r.customMediaUrl ?? r.imageUrl
    return imageUrl ? [{ id: r.id, name: r.name, imageUrl, square: kind.what === 'disco' }] : []
  })
  const image = pictures.length > 0 ? await generateWishlistImage(pictures) : null
  return { content, photoUrl: image?.url, hasNext: page < totalPages - 1, totalPages }
}
