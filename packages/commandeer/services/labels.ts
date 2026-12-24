import { escapeMarkdown } from '@girae/common/utilities/markdown'
import { cativeiroEmoji } from '../constants'

// how a card, an album and "3x" are written in a list
export const copies = (count: number) => count > 1 ? ` (\`${count}x\`)` : ''
export const cardLabel = (c: { id: number; name: string; rarityEmoji: string }) => `${c.rarityEmoji} \`${c.id}\`. **${escapeMarkdown(c.name)}**`
// with the collection or artist, and how many the reader has
export const ownedCopies = (count: number) => count > 0 ? ` \`${count}x\`` : ''
export const cardLine = (c: { id: number; name: string; rarityEmoji: string; subcategoryName: string | null }, owned: number) =>
  `${cardLabel(c)} — _${escapeMarkdown(c.subcategoryName ?? '?')}_${ownedCopies(owned)}${owned > 0 ? ` ${cativeiroEmoji(owned)}` : ''}`
export const TYPE_EMOJI = { album: '💽', single: '🎵' }
export const entryLabel = (e: { id: number; name: string; type: 'album' | 'single' }) => `${TYPE_EMOJI[e.type]} \`${e.id}\`. **${escapeMarkdown(e.name)}**`
export const entryLine = (e: { id: number; name: string; type: 'album' | 'single'; artistName: string }, owned: number) =>
  `${entryLabel(e)} — _${escapeMarkdown(e.artistName)}_${ownedCopies(owned)}`
