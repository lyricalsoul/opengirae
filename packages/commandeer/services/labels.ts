import { escapeMarkdown } from '@girae/common/utilities/markdown'

// how a card, an album and "3x" are written in a list
export const copies = (count: number) => count > 1 ? ` (\`${count}x\`)` : ''
export const cardLabel = (c: { id: number; name: string; rarityEmoji: string }) => `${c.rarityEmoji} \`${c.id}\`. **${escapeMarkdown(c.name)}**`
export const TYPE_EMOJI = { album: '💽', single: '🎵' }
export const entryLabel = (e: { id: number; name: string; type: 'album' | 'single' }) => `${TYPE_EMOJI[e.type]} \`${e.id}\`. **${escapeMarkdown(e.name)}**`
