import { normalizeText } from "@girae/common/utilities/normalizeText"

const RARITY_EMOJI: Record<string, string> = { '🥇': 'Lendário', '🥈': 'Raro', '🥉': 'Comum' }
const CATEGORY_EMOJI_ID: Record<string, number> = {
  '📕': 3, '🍿': 4, '🪩': 2, '🎭': 6, '📚': 7, '🕹': 5, '🎎': 4, '⭐️': 2, '💽': 1
}
export interface ParsedCardListing {
  name: string
  rarity: string
  subcategory: string
  categoryId: number
}

const LINE_RE = /^(\S+)\s+\d+\.\s*(.+)$/u

export function parseCardListing(text: string): ParsedCardListing | null {
  const lines = text.split('\n')
  const rarityMatch = lines[0]?.match(LINE_RE)
  const categoryMatch = lines[1]?.match(LINE_RE)
  if (!rarityMatch || !categoryMatch) return null

  const rarity = RARITY_EMOJI[rarityMatch[1]!]
  const categoryId = CATEGORY_EMOJI_ID[categoryMatch[1]!]
  if (!rarity || !categoryId) return null

  return { name: rarityMatch[2]!.trim(), rarity, subcategory: categoryMatch[2]!.trim(), categoryId }
}

export interface ParsedSubcategoryListing {
  subcategory: string
  categoryId: number
}

export function parseSubcategoryListing(text: string): ParsedSubcategoryListing | null {
  const match = text.split('\n')[0]?.match(LINE_RE)
  if (!match) return null
  const categoryId = CATEGORY_EMOJI_ID[match[1]!]
  if (!categoryId) return null
  return { subcategory: match[2]!.trim(), categoryId }
}

const HEADER_CATEGORY_EMOJI: Record<string, string> = {
  '🌟': 'GIRÁSIA',
  '🎬': 'TV',
  '🎧': 'Música',
  '🌎': 'Variedades',
  '📚': 'ambiguous', // Animangá or Jogos - needs the subcategory name to disambiguate
}

export interface ParsedCardHeader {
  name: string
  categoryHint: string
}

// Shares its shape with parseSubcategoryListing and 📚 collides between them - 🧩 disambiguates.
export function parseCardHeader(text: string): ParsedCardHeader | null {
  if (!text.includes('🧩')) return null
  const match = text.split('\n')[0]?.match(LINE_RE)
  if (!match) return null
  const categoryHint = HEADER_CATEGORY_EMOJI[match[1]!]
  if (!categoryHint) return null
  return { name: match[2]!.trim(), categoryHint }
}

// Strips a leading "<emoji> <id>. " prefix if present, else returns the text as-is.
export function extractCardName(text: string): string {
  const match = text.split('\n')[0]?.match(LINE_RE)
  return (match ? match[2]! : text).trim()
}

export interface CardNameSubcategoryHint {
  name: string
  subcategoryHint: string
}

const HINT_LINE_RE = /^\S+\s*(.+)$/u

export function parseCardNameAndSubcategoryHint(text: string): CardNameSubcategoryHint | null {
  const lines = text.split('\n')
  const nameMatch = lines[0]?.match(LINE_RE)
  const subcategoryMatch = lines[1]?.match(HINT_LINE_RE)
  if (!nameMatch || !subcategoryMatch) return null
  return { name: nameMatch[2]!.trim(), subcategoryHint: subcategoryMatch[1]!.trim() }
}

const plain = (s: string) => s.normalize('NFC').replace(/\p{L}/gu, c => c.normalize('NFD')[0]!)

// '..., categoria Festa de Ano Novo': the event the text names, and the text without it. the rest is read as for any other card
export function takeEvent<T extends { name: string }>(text: string, events: T[]): { event?: T, text: string } {
  for (const event of [...events].sort((a, b) => b.name.length - a.name.length)) {
    const name = plain(event.name).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const found = new RegExp(`(?<![\\p{L}\\p{N}])(?:(?:categoria|evento)\\s*:?\\s*)?${name}(?![\\p{L}\\p{N}])`, 'iu').exec(plain(text))
    if (!found) continue
    const rest = text.normalize('NFC').slice(0, found.index) + text.normalize('NFC').slice(found.index + found[0].length)
    return { event, text: rest.replace(/[ \t]*,(?:[ \t]*,)+/g, ',').replace(/^[\s,]+|[\s,]+$/g, '') }
  }
  return { text }
}

// 'Karina, aespa, Ano Novo, Lendário, GIRÁSIA': the normal category between the commas is what /girar offers for this card of an event
export function findTheme(text: string, names: string[]): string | undefined {
  const parts = text.split(/[,\n]/).map(p => normalizeText(p).replace(/^\s*(?:(?:tags?|tema)\s*:?\s+)?/, '').trim())
  return names.find(name => parts.includes(normalizeText(name)))
}
