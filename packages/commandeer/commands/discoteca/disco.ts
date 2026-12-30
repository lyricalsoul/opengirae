import { Command, Page, CommandArgument, CommandArgumentType } from '@girae/common/commands'
import { reply, replyPage } from '@girae/common/dbos/messaging'
import { DiscotecaDB } from '@girae/database/discoteca'
import { CardsDB } from '@girae/database/cards'
import { UsersDB } from '@girae/database/users'
import { escapeMarkdown } from '@girae/common/utilities/markdown'
import { resolveDisplayEmoji } from '@girae/common/utilities/customEmoji'
import { mention } from '@girae/common/utilities/mention'
import type { IncomingCommand, Platform } from '@girae/common/commands/types'
import { EMOJI } from '../../constants'
import { loadArtistCollection, ARTIST_FILTERS } from '../../services/discoteca/artistCollection'
import { buildFilterArg, filterAdviceText, filterButtonsRow, parseFilterArg } from '@girae/common/utilities/pageFilters'
import { entryFilterConditions, ENTRY_FILTERS } from '../../services/discoteca/entryFilters'
import { fill } from '@girae/i18n'
import { repliesFor, repliesIn, type Replies } from '@girae/common/replies'
import { ambiguousResultsMessage, toId } from '../../services/commandArguments'
import { entryLabel, TYPE_EMOJI } from '../../services/labels'
import { commandText } from '../../services/commandText'

const PAGE_SIZE = 20
export type EntryDetails = NonNullable<Awaited<ReturnType<typeof DiscotecaDB.getEntryWithDetails>>>

export function renderCollectionMarker(total: number, owned: number, what: 'album' | 'single' | 'both', { t }: Replies): string {
  const percent = total > 0 ? Math.round((owned / total) * 100) : 0
  return `${EMOJI.dice} ${fill(t.disco[what].total, { total, owned })}\n${EMOJI.progress} ${fill(t.collection.progress, { percent })}`
}

export const renderEntryLine = (platform: string) => (e: { id: number; name: string; artistName: string; categoryEmoji: string | null; rarityEmoji: string; customEmoji: string | null; ownedCount: number }): string => {
  const countSuffix = e.ownedCount > 0 ? ` \`${e.ownedCount}x\`` : ''
  return `${resolveDisplayEmoji(e.customEmoji, e.rarityEmoji, platform === 'telegram')} \`${e.id}\`. **${escapeMarkdown(e.name)}** ${e.categoryEmoji ?? '🎧'} _${escapeMarkdown(e.artistName)}_${countSuffix}`
}

// the list of /albuns and /singles
async function renderEntriesByTypePage(type: 'album' | 'single', userId: number, page: number, rawArg: string, platform: Platform, say: Replies) {
  const { t, pageOf } = say
  const { active, rest } = parseFilterArg(rawArg)
  const offset = page * PAGE_SIZE
  const { rows, total, owned, filteredTotal } = await DiscotecaDB.getEntriesByType(type, userId, PAGE_SIZE, offset, entryFilterConditions(active))
  const totalPages = Math.max(1, Math.ceil(filteredTotal / PAGE_SIZE))

  return {
    content: `${t.disco[type].title}
${renderCollectionMarker(total, owned, type, say)}
${filterAdviceText(ENTRY_FILTERS, active, filteredTotal, t.disco[type].many, say)}
${rows.map(renderEntryLine(platform)).join('\n') || t.disco.none}${pageOf(page, totalPages, '\n\n')}`,
    hasNext: offset + rows.length < filteredTotal,
    totalPages,
    extraRows: [filterButtonsRow(ENTRY_FILTERS, active, rest)],
  }
}

// the body of /albuns and /singles
export async function showEntries(ctx: IncomingCommand, type: 'album' | 'single', handler: string, entry?: EntryDetails) {
  if (entry) return showEntry(ctx, entry)
  const user = await UsersDB.getUserByPlatformAccount(ctx.message.platform, ctx.message.author.id)
  const arg = buildFilterArg([], '')
  await replyPage(ctx, handler, arg, await renderEntriesByTypePage(type, user?.id ?? 0, 0, arg, ctx.message.platform, repliesIn(ctx.locale)))
}

export async function entriesPage(type: 'album' | 'single', arg: string, page: number, authorId: string, platform: Platform) {
  const user = await UsersDB.getUserByPlatformAccount(platform, authorId)
  return renderEntriesByTypePage(type, user?.id ?? 0, page, arg, platform, await repliesFor(platform, authorId))
}

async function renderArtistsPage(userId: number, page: number, say: Replies) {
  const offset = page * PAGE_SIZE
  const [{ rows, total }, overall] = await Promise.all([
    DiscotecaDB.getArtistsPage(userId, PAGE_SIZE, offset),
    DiscotecaDB.getOverallCounts(userId),
  ])
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE))

  const lines = rows.map(a => {
    const emoji = a.rarityEmoji ?? '🎧'
    const pct = a.totalWorks > 0 ? Math.round((a.ownedWorks / a.totalWorks) * 100) : 0
    return `${emoji} **${escapeMarkdown(a.name)}** (${a.ownedWorks}/${a.totalWorks}) _${pct}%_`
  }).join('\n')
  const marker = renderCollectionMarker(overall.total, overall.owned, 'both', say)

  return { content: `${say.t.disco.mine}\n${marker}\n\n${lines}${say.pageOf(page, totalPages, '\n\n')}`, hasNext: offset + rows.length < total, totalPages }
}

async function artistCardLine(artistId: number, artistName: string, userId: number | undefined): Promise<string> {
  const artist = await DiscotecaDB.getArtist(artistId)
  if (!artist?.cardId) return `🎧 **${escapeMarkdown(artistName)}**`

  const card = await CardsDB.getCardWithDetails(artist.cardId)
  if (!card) return `🎧 **${escapeMarkdown(artistName)}**`

  const owned = userId ? await CardsDB.getUserCard(userId, card.id) : undefined
  const countSuffix = owned?.count ? ` \`x${owned.count}\`` : ''
  return `${card.categoryEmoji ?? '🎧'} \`${card.id}\`. **${escapeMarkdown(card.name)}**${countSuffix}`
}

type OwnedEntry = Awaited<ReturnType<typeof DiscotecaDB.getUserDiscoteca>>

export async function resolveEntryMedia(platform: string, entry: EntryDetails, owned?: OwnedEntry): Promise<
  | { kind: 'audio'; audioFileId?: string; audioUrl?: string; thumbnailUrl?: string }
  | { kind: 'photo'; photoUrl?: string; isVideo?: boolean }
> {
  const hasAudio = entry.type === 'single' && platform === 'telegram' && (entry.previewUrl || entry.telegramFileId)
  if (hasAudio) {
    return {
      kind: 'audio',
      audioFileId: entry.telegramFileId ?? undefined,
      audioUrl: entry.telegramFileId ? undefined : entry.previewUrl ?? undefined,
      thumbnailUrl: entry.artworkUrl ?? undefined,
    }
  }

  if (owned?.customMediaUrl) return { kind: 'photo', photoUrl: owned.customMediaUrl, isVideo: owned.customMediaType === 'video' }
  if (entry.type === 'album') return { kind: 'photo', photoUrl: entry.animatedArtworkUrl ?? entry.artworkUrl ?? undefined }

  if (entry.albumId) {
    const album = await DiscotecaDB.getEntry(entry.albumId)
    return { kind: 'photo', photoUrl: album?.artworkUrl ?? entry.artworkUrl ?? undefined }
  }
  return { kind: 'photo', photoUrl: entry.artworkUrl ?? undefined }
}

export async function showEntry(ctx: IncomingCommand, entry: EntryDetails) {
  const user = await UsersDB.getUserByPlatformAccount(ctx.message.platform, ctx.message.author.id)
  const [owned, genres, linkedSingles, cardLine] = await Promise.all([
    user ? DiscotecaDB.getUserDiscoteca(user.id, entry.id) : undefined,
    DiscotecaDB.getGenresForEntry(entry.id),
    entry.type === 'album' ? DiscotecaDB.getLinkedSingles(entry.id, user?.id ?? 0) : Promise.resolve([]),
    artistCardLine(entry.artistId, entry.artistName, user?.id),
  ])
  const count = owned?.count ?? 0
  const { t, locale } = repliesIn(ctx.locale)
  const countSuffix = count > 0 ? ` \`x${count}\`` : ''
  const genresLines = genres.length > 0
    ? fill(t.disco[entry.type].genres, { genres: new Intl.ListFormat(locale).format(genres.map(g => escapeMarkdown(g.name))) })
    : `${TYPE_EMOJI[entry.type]} ${t.disco.noGenre}`

  const linkedSinglesBlock = entry.type === 'album' && linkedSingles.length > 0
    ? '\n\n' + linkedSingles.map(renderEntryLine(ctx.message.platform)).join('\n')
    : ''

  const text = `${resolveDisplayEmoji(owned?.customEmoji, entry.rarityEmoji, ctx.message.platform === 'telegram')} \`${entry.id}\`. **${escapeMarkdown(entry.name)}**${countSuffix}
${cardLine}

${genresLines}${linkedSinglesBlock}

👾 \`${user?.id ?? '?'}\`. ${mention(ctx.message.platform, ctx.message.author.id, ctx.message.author.name)}`

  const buttons = entry.appleMusicUrl ? [[{ text: t.disco.appleMusic, url: entry.appleMusicUrl }]] : undefined
  const media = await resolveEntryMedia(ctx.message.platform, entry, owned)

  if (media.kind === 'audio') {
    await reply(ctx, {
      content: text,
      audioFileId: media.audioFileId,
      audioUrl: media.audioUrl,
      audio: { entryId: entry.id, performer: entry.artistName, title: entry.name, thumbnailUrl: media.thumbnailUrl },
      buttonRows: buttons,
    })
    return
  }

  await reply(ctx, { content: text, photoUrl: media.photoUrl, isVideo: media.isVideo, buttonRows: buttons })
}

type Artist = NonNullable<Awaited<ReturnType<typeof DiscotecaDB.getArtist>>>

type DiscoQuery = { ok: true; artist: Artist } | { ok: true; entry: EntryDetails } | { ok: false; message: string }

const plainName = (name: string) => name.normalize('NFKD').replace(/\p{M}/gu, '').trim().toLowerCase()

async function resolveDiscoQuery(raw: string, { t, locale }: Replies): Promise<DiscoQuery> {
  if (/^\d+$/.test(raw)) {
    // the lists show the ids of titles, and cards have the same numbers, so the title comes first
    const entry = await DiscotecaDB.getEntryWithDetails(toId(raw))
    if (entry) return { ok: true, entry }
    const artist = await DiscotecaDB.getArtistByCardId(toId(raw))
    return artist ? { ok: true, artist } : { ok: false, message: t.arguments.notFound.entry.id }
  }

  const results = await DiscotecaDB.searchArtistsByName(raw, 100)
  const exact = results.filter(a => plainName(a.name) === plainName(raw))
  const found = exact.length === 1 ? exact : results
  if (found.length > 1) {
    return { ok: false, message: ambiguousResultsMessage(found.map(a => `🎧 **${escapeMarkdown(a.name)}**`), locale, t.arguments.useName) }
  }
  const artist = found[0] ? await DiscotecaDB.getArtist(found[0].id) : null
  return artist ? { ok: true, artist } : { ok: false, message: t.arguments.artist }
}

async function renderArtistCollectionPage(rawArg: string, page: number, viewerPlatformId: string, platform: Platform, say: Replies) {
  const { t, pageOf } = say
  const loaded = await loadArtistCollection(rawArg, viewerPlatformId, platform)
  if (!loaded) return null
  const { artist, entries, owned, total, active, rest } = loaded

  const totalPages = Math.max(1, Math.ceil(entries.length / PAGE_SIZE))
  const slice = entries.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE)

  const lines = slice.map(e => `${resolveDisplayEmoji(e.customEmoji, e.rarityEmoji, platform === 'telegram')} ${entryLabel(e)}${e.ownedCount > 0 ? ` \`${e.ownedCount}x\`` : ''}`).join('\n') || t.disco.none
  const advice = filterAdviceText(ARTIST_FILTERS, active, entries.length, t.disco.both.many, say)

  return {
    content: `🎧 **${escapeMarkdown(artist.name)}**\n${renderCollectionMarker(total, owned, 'both', say)}\n${advice}\n${lines}${pageOf(page, totalPages, '\n\n')}`,
    photoUrl: artist.imageUrl ?? undefined,
    hasNext: page < totalPages - 1,
    totalPages,
    extraRows: [filterButtonsRow(ARTIST_FILTERS, active, rest)],
  }
}

export default class DiscoCommand extends Command {
  static override info = {
    name: 'disco',
    ...commandText('disco'),
    aliases: ['mydisco', 'minhadisco', 'minhadiscografia', 'discoteca'],
  }

  @CommandArgument([{ name: 'query', type: CommandArgumentType.STRING, nullable: true }])
  static override async execute(ctx: IncomingCommand, args: { query?: string }) {
    const say = repliesIn(ctx.locale)
    if (args.query) {
      const resolved = await resolveDiscoQuery(args.query.trim(), say)
      if (!resolved.ok) { await reply(ctx, resolved.message); return }
      if ('entry' in resolved) return showEntry(ctx, resolved.entry)

      const arg = buildFilterArg([], String(resolved.artist.id))
      const page = await renderArtistCollectionPage(arg, 0, ctx.message.author.id, ctx.message.platform, say)
      if (page) await replyPage(ctx, 'discoArtist', arg, page)
      return
    }

    const user = await UsersDB.getUserByPlatformAccount(ctx.message.platform, ctx.message.author.id)
    if (!user) return

    if (!(await DiscotecaDB.hasAnyUserDiscoteca(user.id))) {
      await reply(ctx, say.t.disco.emptyMine)
      return
    }
    await replyPage(ctx, 'disco', String(user.id), await renderArtistsPage(user.id, 0, say))
  }

  @Page({ name: 'disco', restricted: true })
  static async discoPage(arg: string, page: number, authorId: string, platform: Platform) {
    return renderArtistsPage(parseInt(arg, 10), page, await repliesFor(platform, authorId))
  }

  @Page({ name: 'discoArtist', restricted: true })
  static async discoArtistPage(arg: string, page: number, authorId: string, platform: Platform) {
    return renderArtistCollectionPage(arg, page, authorId, platform, await repliesFor(platform, authorId))
  }
}
