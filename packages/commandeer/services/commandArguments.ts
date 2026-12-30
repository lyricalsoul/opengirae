import { CommandArgumentType, type CommandArgumentSpec } from '@girae/common/commands'
import { reply, replyPage } from '@girae/common/dbos/messaging'
import { fill, type Locale } from '@girae/i18n'
import { repliesIn } from '@girae/common/replies'
import type { IncomingCommand } from '@girae/common/commands/types'
import { CardsDB } from '@girae/database/cards'
import { UsersDB } from '@girae/database/users'
import { VanitiesDB } from '@girae/database/vanities'
import { EconomyDB } from '@girae/database/economy'
import { DiscotecaDB } from '@girae/database/discoteca'
import { isUnrevealed } from '@girae/database/eventRules'
import { escapeMarkdown } from '@girae/common/utilities/markdown'
import { normalizeText } from '@girae/common/utilities/normalizeText'
import { isEmojiOnly } from './cards/cativeiro'
import { replyUsage } from './commandText'
import { cardLabel, entryLabel } from './labels'
import { renderCardSearchResults } from './cards/search'

const GREEDY_TYPES = new Set([
  CommandArgumentType.STRING,
  CommandArgumentType.CARD,
  CommandArgumentType.CATEGORY,
  CommandArgumentType.SUBCATEGORY,
  CommandArgumentType.DISCOTECA_GENRE,
  CommandArgumentType.DISCOTECA_SUBCATEGORY,
  CommandArgumentType.DISCOTECA_ENTRY,
  CommandArgumentType.DISCOTECA_ARTIST,
  CommandArgumentType.VANITY_ITEM,
])

export function splitPositionalTokens(args: string[], specs: CommandArgumentSpec[], ctx?: IncomingCommand): (string | undefined)[] {
  let cursor = 0
  return specs.map((spec, i) => {
    if (spec.type === CommandArgumentType.USER_MENTION && ctx?.message.replyTo) return undefined

    const isLast = i === specs.length - 1
    const raw = (isLast && GREEDY_TYPES.has(spec.type))
      ? args.slice(cursor).join(' ').trim()
      : (args[cursor] ?? '').trim()
    cursor++
    return raw === '' ? undefined : raw
  })
}

export type ParseOutcome =
  | { ok: true; value: unknown }
  | { ok: false; message?: string; handled?: boolean }

// ids are 32-bit in the database, which refuses a query with a bigger one. The limit itself is an id nobody has
const MAX_ID = 2_147_483_647
export const toId = (digits: string) => Math.max(-MAX_ID, Math.min(parseInt(digits, 10), MAX_ID))

function parseStrictId(raw: string): number | undefined {
  return /^-?\d+$/.test(raw) ? toId(raw) : undefined
}

function parseNumber(raw: string): ParseOutcome {
  const n = /^-?\d+$/.test(raw) ? parseInt(raw, 10) : NaN
  return Math.abs(n) <= MAX_ID ? { ok: true, value: n } : { ok: false }
}

const AMBIGUOUS_RESULTS_SHOWN = 15

// telegram caps messages at 4096 chars - a raw dump of up to 100 matches has hit that limit in prod
export function ambiguousResultsMessage(lines: string[], locale?: Locale, howToPick?: string): string {
  const t = repliesIn(locale).t.arguments
  const shown = lines.slice(0, AMBIGUOUS_RESULTS_SHOWN)
  const rest = lines.length - shown.length
  const extra = rest > 0 ? `\n\n${fill(t.moreResults, { count: rest })}` : ''
  return `${fill(t.results, { count: lines.length })}\n\n${shown.join('\n')}${extra}\n\n${howToPick ?? t.useId}`
}

// `23137:15` is 15 copies, and a repeated id adds up. undefined when any token is something else
export function parseIdQuantities(tokens: string[]): Map<number, number> | undefined {
  const quantities = new Map<number, number>()
  for (const token of tokens) {
    const match = token.match(/^(\d+)(?::([1-9]\d*))?$/)
    if (!match) return undefined
    const id = toId(match[1]!)
    quantities.set(id, (quantities.get(id) ?? 0) + (match[2] ? parseInt(match[2], 10) : 1))
  }
  return quantities
}

export const MAX_IDS = 50
export const tooManyIds = (locale?: Locale) => fill(repliesIn(locale).t.arguments.tooManyIds, { max: MAX_IDS })

// a list of ids with quantities, or a single name/id for `resolve` to look up (it words the "not found")
export async function resolveIdQuantities(raw: string, resolve: (raw: string, locale?: Locale) => Promise<ParseOutcome>, locale?: Locale):
  Promise<{ ok: true; quantities: Map<number, number> } | { ok: false; message?: string }> {
  const tokens = raw.split(/\s+/).filter(Boolean)
  const quantities = parseIdQuantities(tokens)
  if (!quantities || (tokens.length === 1 && !raw.includes(':'))) {
    const outcome = await resolve(raw, locale)
    return outcome.ok ? { ok: true, quantities: new Map([[(outcome.value as { id: number }).id, 1]]) } : outcome
  }
  return tokens.length > MAX_IDS ? { ok: false, message: tooManyIds(locale) } : { ok: true, quantities }
}

// ids with fewer copies than asked for are left out whole
export function splitByOwned(requested: Map<number, number>, ownedById: Map<number, number>) {
  const enough = new Map<number, number>()
  const missing: number[] = []
  for (const [id, count] of requested) {
    if ((ownedById.get(id) ?? 0) >= count) enough.set(id, count)
    else missing.push(id)
  }
  return { enough, missing }
}

export async function resolveCardByIdOrName(raw: string, locale?: Locale): Promise<ParseOutcome> {
  return parseCard(raw, locale)
}

export async function resolveSubcategoryByIdOrName(raw: string, locale?: Locale): Promise<ParseOutcome> {
  return parseSubcategory(raw, locale)
}

export async function resolveCategoryByIdOrName(raw: string, locale?: Locale): Promise<ParseOutcome> {
  return parseCategory(raw, locale)
}

export async function resolveDiscotecaSubcategoryByIdOrName(raw: string, locale?: Locale): Promise<ParseOutcome> {
  return parseDiscotecaSubcategory(raw, undefined, locale)
}

export async function resolveDiscotecaAlbumByIdOrName(raw: string, locale?: Locale): Promise<ParseOutcome> {
  return parseDiscotecaEntry(raw, 'album', locale)
}

// no entryType - matches an album OR a single, for commands that don't care which.
export async function resolveDiscotecaEntryByIdOrName(raw: string, locale?: Locale): Promise<ParseOutcome> {
  return parseDiscotecaEntry(raw, undefined, locale)
}

// forStaff: finds what is in an event that hasn't started, which to everybody else doesn't exist yet
async function parseCard(raw: string, locale?: Locale, ctx?: IncomingCommand, opts?: { paginatedAmbiguous?: boolean; forStaff?: boolean }): Promise<ParseOutcome> {
  const find = async (id: number) => {
    const card = await CardsDB.getCardWithDetails(id)
    return card && (opts?.forStaff || !isUnrevealed(card)) ? card : undefined
  }
  const asId = parseStrictId(raw)
  if (asId !== undefined) {
    const card = await find(asId)
    return card ? { ok: true, value: card } : { ok: false, message: repliesIn(locale).t.arguments.notFound.card.id }
  }

  const byAlias = await CardsDB.getCardByAlias(raw)
  if (byAlias) {
    const card = await find(byAlias.id)
    if (card) return { ok: true, value: card }
  }

  const results = await CardsDB.searchCardsByName(raw, 100, opts?.forStaff)
  if (results.length === 0) return { ok: false, message: repliesIn(locale).t.arguments.notFound.card.name }
  if (results.length > 1) {
    // the search goes in the buttons' data, where telegram allows 64 bytes with the handler, the page and the user id
    if (opts?.paginatedAmbiguous && ctx && Buffer.byteLength(raw) <= 24) {
      await replyPage(ctx, 'cardsearch', raw, await renderCardSearchResults(raw, 0, repliesIn(locale)))
      return { ok: false, handled: true }
    }
    const lines = results.map(c => `${cardLabel(c)} ${c.categoryEmoji ?? ''} _${escapeMarkdown(c.subcategoryName ?? '')}_`)
    return { ok: false, message: ambiguousResultsMessage(lines, locale) }
  }

  const card = await find(results[0]!.id)
  return card ? { ok: true, value: card } : { ok: false }
}

const LISTED_OPTIONS = 60

// categories and genres are few, so they're all loaded: names match without accents ("musica" finds "Música"), and a miss lists what there is
async function parseFromList<T extends { id: number; name: string }>(raw: string, all: T[], emoji: (row: T) => string, notFound: string, locale?: Locale): Promise<ParseOutcome> {
  const line = (row: T) => `${emoji(row)} \`${row.id}\`. **${escapeMarkdown(row.name)}**`
  const id = parseStrictId(raw)
  const query = normalizeText(raw)
  const results = all.filter(row => id !== undefined ? row.id === id : normalizeText(row.name).includes(query))
  if (results.length === 1) return { ok: true, value: results[0] }
  if (results.length > 1) {
    const exact = results.filter(row => normalizeText(row.name) === query)
    return exact.length === 1 ? { ok: true, value: exact[0] } : { ok: false, message: ambiguousResultsMessage(results.map(line), locale) }
  }
  const rest = all.length - LISTED_OPTIONS
  const more = rest > 0 ? `\n${fill(repliesIn(locale).t.arguments.moreResults, { count: rest })}` : ''
  return { ok: false, message: `${notFound}\n\n${all.slice(0, LISTED_OPTIONS).map(line).join('\n')}${more}` }
}

async function parseCategory(raw: string, locale?: Locale, forStaff = false): Promise<ParseOutcome> {
  const all = (await CardsDB.getCategories()).filter(c => forStaff || !isUnrevealed(c))
  return parseFromList(raw, all, c => c.emoji, repliesIn(locale).t.arguments.category, locale)
}

async function parseDiscotecaGenre(raw: string, locale?: Locale): Promise<ParseOutcome> {
  return parseFromList(raw, await DiscotecaDB.getGenres(), () => '🎼', repliesIn(locale).t.arguments.genre, locale)
}

async function parseDiscotecaSubcategory(raw: string, type?: 'album' | 'single', locale?: Locale): Promise<ParseOutcome> {
  const all = (await DiscotecaDB.getSubcategories()).filter(s => !type || s.isAlbum === (type === 'album'))
  return parseFromList(raw, all, s => s.emoji, repliesIn(locale).t.arguments.genre, locale)
}

async function parseDiscotecaEntry(raw: string, entryType?: 'album' | 'single', locale?: Locale): Promise<ParseOutcome> {
  const notFound = repliesIn(locale).t.arguments.notFound[entryType ?? 'entry']

  const asId = parseStrictId(raw)
  if (asId !== undefined) {
    const entry = await DiscotecaDB.getEntryWithDetails(asId)
    if (!entry || (entryType && entry.type !== entryType)) return { ok: false, message: notFound.id }
    return { ok: true, value: entry }
  }

  const results = await DiscotecaDB.searchEntriesByName(raw, 100, entryType)
  if (results.length === 0) return { ok: false, message: notFound.name }
  if (results.length > 1) {
    const lines = results.map(e => `${entryLabel(e)} _${escapeMarkdown(e.artistName)}_`)
    return { ok: false, message: ambiguousResultsMessage(lines, locale) }
  }

  const entry = await DiscotecaDB.getEntryWithDetails(results[0]!.id)
  return entry ? { ok: true, value: entry } : { ok: false }
}

async function parseDiscotecaArtist(raw: string, locale?: Locale): Promise<ParseOutcome> {
  const asId = parseStrictId(raw)
  if (asId !== undefined) {
    const artist = await DiscotecaDB.getArtist(asId)
    return artist ? { ok: true, value: artist } : { ok: false, message: repliesIn(locale).t.arguments.artist }
  }

  const results = await DiscotecaDB.searchArtistsByName(raw, 100)
  if (results.length === 0) return { ok: false, message: repliesIn(locale).t.arguments.artist }
  if (results.length > 1) {
    const lines = results.map(a => `🎧 \`${a.id}\`. **${escapeMarkdown(a.name)}**`)
    return { ok: false, message: ambiguousResultsMessage(lines, locale) }
  }

  const artist = await DiscotecaDB.getArtist(results[0]!.id)
  return artist ? { ok: true, value: artist } : { ok: false }
}

async function parseVanityItem(raw: string, vanityType: 'background' | 'sticker', showBasePrice?: boolean, locale?: Locale): Promise<ParseOutcome> {
  const { t, num } = repliesIn(locale)
  const notFound = t.arguments.notFound[vanityType]
  const asId = parseStrictId(raw)
  if (asId !== undefined) {
    const item = await VanitiesDB.getStoreItemById(asId)
    return (item && item.type === vanityType) ? { ok: true, value: item } : { ok: false, message: notFound.id }
  }

  const results = await VanitiesDB.searchStoreItemsByType(vanityType, raw, 100)
  if (results.length === 0) return { ok: false, message: notFound.name }
  if (results.length > 1) {
    const lines = await Promise.all(results.map(async i => {
      const price = showBasePrice ? i.price : await EconomyDB.applyInflation(i.price)
      return `💸 \`${i.id}\`. **${escapeMarkdown(i.title)}** — ${fill(t.arguments.price, { price: num(price) })}`
    }))
    return { ok: false, message: ambiguousResultsMessage(lines, locale) }
  }

  const item = await VanitiesDB.getStoreItemById(results[0]!.id)
  return item ? { ok: true, value: item } : { ok: false }
}

const HEX_COLOR_REGEX = /^#?[0-9a-fA-F]{6}$/

function parseHexColor(raw: string, locale?: Locale): ParseOutcome {
  if (!HEX_COLOR_REGEX.test(raw)) return { ok: false, message: repliesIn(locale).t.arguments.hexColor }
  return { ok: true, value: raw.startsWith('#') ? raw : `#${raw}` }
}

const TRUE_TOKENS = new Set(['yes', 'sim', '1', 'on', 'ativar'])
const FALSE_TOKENS = new Set(['no', 'nao', 'não', '0', 'off', 'desativar'])

const CUSTOM_EMOJI_WIRE_TAG_REGEX = /^<tg-emoji:(\d+)>(.+)<\/tg-emoji>$/

function parseEmoji(raw: string, locale?: Locale): ParseOutcome {
  const trimmed = raw.trim()
  const wireMatch = trimmed.match(CUSTOM_EMOJI_WIRE_TAG_REGEX)
  if (wireMatch) return { ok: true, value: `<tg-emoji emoji-id="${wireMatch[1]}">${wireMatch[2]}</tg-emoji>` }
  if (isEmojiOnly(trimmed)) return { ok: true, value: trimmed }
  return { ok: false, message: repliesIn(locale).t.arguments.emoji }
}

function parseBoolean(raw: string): ParseOutcome {
  const normalized = raw.toLowerCase()
  if (TRUE_TOKENS.has(normalized)) return { ok: true, value: true }
  if (FALSE_TOKENS.has(normalized)) return { ok: true, value: false }
  return { ok: false }
}

async function parseSubcategory(raw: string, locale?: Locale, forStaff = false): Promise<ParseOutcome> {
  const find = async (id: number) => {
    const subcategory = await CardsDB.getSubcategory(id)
    const category = subcategory && await CardsDB.getCategory(subcategory.categoryId)
    return category && (forStaff || !isUnrevealed(category)) ? subcategory : undefined
  }
  const asId = parseStrictId(raw)
  if (asId !== undefined) {
    const subcategory = await find(asId)
    return subcategory ? { ok: true, value: subcategory } : { ok: false, message: repliesIn(locale).t.arguments.notFound.subcategory.id }
  }

  const byAlias = await CardsDB.getSubcategoryByAlias(raw)
  if (byAlias && await find(byAlias.id)) return { ok: true, value: byAlias }

  // a name is the normal collection's. the one of an event with the same name is found by its id
  const found = await CardsDB.searchSubcategoriesByName(raw, 100, forStaff)
  const results = found.some(s => !s.isEvent) ? found.filter(s => !s.isEvent) : found
  if (results.length === 0) return { ok: false, message: repliesIn(locale).t.arguments.notFound.subcategory.name }
  if (results.length > 1) {
    const lines = results.map(s => `${s.categoryEmoji} \`${s.id}\`. **${escapeMarkdown(s.name)}**`)
    return { ok: false, message: ambiguousResultsMessage(lines, locale) }
  }

  const subcategory = await find(results[0]!.id)
  return subcategory ? { ok: true, value: subcategory } : { ok: false }
}

async function parseUserMention(raw: string | undefined, ctx: IncomingCommand): Promise<ParseOutcome> {
  const t = repliesIn(ctx.locale).t.arguments
  const replyToId = ctx.message.replyTo?.author.id
  if (replyToId) return { ok: true, value: replyToId }
  if (!raw) return { ok: false }

  if (raw.startsWith('@')) {
    const username = raw.slice(1)
    const user = await UsersDB.getUserByUsername(username)
    if (!user) return { ok: false, message: fill(t.username, { name: escapeMarkdown(username) }) }

    const platformId = await UsersDB.getPlatformIdForUser(user.id, ctx.message.platform)
    return platformId
      ? { ok: true, value: platformId }
      : { ok: false, message: fill(t.usernameNotLinked, { name: escapeMarkdown(username) }) }
  }

  if (/^\d+$/.test(raw)) {
    if (raw.length >= 16) return { ok: true, value: raw }

    const user = await UsersDB.getUserById(toId(raw))
    if (!user) return { ok: false, message: fill(t.userId, { id: raw }) }

    const platformId = await UsersDB.getPlatformIdForUser(user.id, ctx.message.platform)
    return platformId
      ? { ok: true, value: platformId }
      : { ok: false, message: fill(t.userIdNotLinked, { id: raw }) }
  }

  return { ok: false }
}

async function parseValue(spec: CommandArgumentSpec, raw: string | undefined, ctx: IncomingCommand, forStaff: boolean): Promise<ParseOutcome> {
  if (spec.type === CommandArgumentType.USER_MENTION) return parseUserMention(raw, ctx)
  if (raw === undefined) return { ok: false }

  switch (spec.type) {
    case CommandArgumentType.NUMBER: return parseNumber(raw)
    case CommandArgumentType.STRING: return { ok: true, value: raw }
    case CommandArgumentType.HEX_COLOR: return parseHexColor(raw, ctx.locale)
    case CommandArgumentType.BOOLEAN: return parseBoolean(raw)
    case CommandArgumentType.EMOJI: return parseEmoji(raw, ctx.locale)
    case CommandArgumentType.CARD: return parseCard(raw, ctx.locale, ctx, { paginatedAmbiguous: spec.paginatedAmbiguous && !forStaff, forStaff })
    case CommandArgumentType.CATEGORY: return parseCategory(raw, ctx.locale, forStaff)
    case CommandArgumentType.SUBCATEGORY: return parseSubcategory(raw, ctx.locale, forStaff)
    case CommandArgumentType.DISCOTECA_GENRE: return parseDiscotecaGenre(raw, ctx.locale)
    case CommandArgumentType.DISCOTECA_SUBCATEGORY: return parseDiscotecaSubcategory(raw, spec.subcategoryType, ctx.locale)
    case CommandArgumentType.DISCOTECA_ENTRY: return parseDiscotecaEntry(raw, spec.entryType, ctx.locale)
    case CommandArgumentType.DISCOTECA_ARTIST: return parseDiscotecaArtist(raw, ctx.locale)
    case CommandArgumentType.VANITY_ITEM: return parseVanityItem(raw, spec.vanityType, spec.showBasePrice, ctx.locale)
  }
}

export type CommandArgumentResult =
  | { ok: true; values: Record<string, unknown> }
  | { ok: false; message?: string; handled?: boolean }

export async function parseCommandArguments(
  specs: CommandArgumentSpec[],
  args: string[],
  ctx: IncomingCommand,
  forStaff = false,
): Promise<CommandArgumentResult> {
  const tokens = splitPositionalTokens(args, specs, ctx)
  const values: Record<string, unknown> = {}

  for (let i = 0; i < specs.length; i++) {
    const spec = specs[i]!
    const raw = tokens[i]

    if (raw === undefined && spec.type !== CommandArgumentType.USER_MENTION) {
      if (spec.nullable) { values[spec.name] = undefined; continue }
      return { ok: false }
    }

    const outcome = await parseValue(spec, raw, ctx, forStaff)
    if (!outcome.ok) {
      if (outcome.message || outcome.handled) return { ok: false, message: outcome.message, handled: outcome.handled }
      if (spec.nullable) { values[spec.name] = undefined; continue }
      return { ok: false }
    }

    if (spec.guard) {
      const guardResult = await spec.guard(outcome.value, ctx)
      if (guardResult === false) return { ok: false }
      if (typeof guardResult === 'string') return { ok: false, message: guardResult }
    }

    values[spec.name] = outcome.value
  }

  return { ok: true, values }
}

export async function resolveCommandArguments(
  specs: CommandArgumentSpec[],
  ctx: IncomingCommand,
  info: { name: string; usage?: string; guards?: string[] },
): Promise<Record<string, unknown> | null> {
  const result = await parseCommandArguments(specs, ctx.args, ctx, !!info.guards?.length)
  if (result.ok) return result.values

  if (!result.handled) await (result.message ? reply(ctx, result.message) : replyUsage(ctx, info))
  return null
}
