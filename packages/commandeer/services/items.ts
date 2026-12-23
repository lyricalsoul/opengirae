import { CardsDB, InsufficientCardError } from '@girae/database/cards'
import { DiscotecaDB, InsufficientDiscotecaEntryError } from '@girae/database/discoteca'
import { escapeMarkdown } from '@girae/common/utilities/markdown'
import type { Locale } from '@girae/i18n'
import { resolveCardByIdOrName, resolveDiscotecaEntryByIdOrName, type ParseOutcome } from './commandArguments'

export interface Item { id: number; name: string; label: string; imageUrl: string | null; rarityName: string }

// what cards and albums/singles do differently in the commands that exist for both
export interface ItemKind {
  // the key of its texts in replies/trade.pkl, donate.pkl and tradable.pkl
  what: 'cards' | 'disco'
  emoji: string
  resolve: (raw: string, locale?: Locale) => Promise<ParseOutcome>
  byIds: (ids: number[]) => Promise<Item[]>
  owned: (userId: number, ids: number[]) => Promise<Map<number, number>>
  allOwned: (userId: number) => Promise<Map<number, number>>
  setTradable: (userId: number, id: number, tradable: boolean) => Promise<unknown>
  // turns copies into coins, or says which id there weren't enough of
  sell: (userId: number, ids: number[]) => Promise<{ ok: true; totalCoinsAwarded: number } | { ok: false; id: number }>
  // the user who no longer has what they offered
  insufficientUserId: (e: unknown) => number | undefined
}

export const copies = (count: number) => count > 1 ? ` (\`${count}x\`)` : ''
export const cardLabel = (c: { id: number; name: string; rarityEmoji: string }) => `${c.rarityEmoji} \`${c.id}\`. **${escapeMarkdown(c.name)}**`
export const TYPE_EMOJI = { album: '💽', single: '🎵' }
export const entryLabel = (e: { id: number; name: string; type: 'album' | 'single' }) => `${TYPE_EMOJI[e.type]} \`${e.id}\`. **${escapeMarkdown(e.name)}**`

export const cardItems: ItemKind = {
  what: 'cards',
  emoji: '🃏',
  resolve: resolveCardByIdOrName,
  byIds: async ids => (await CardsDB.getCardsByIds(ids)).map(c => ({ id: c.id, name: c.name, label: cardLabel(c), imageUrl: c.imageUrl, rarityName: c.rarityName })),
  owned: async (userId, ids) => new Map((await CardsDB.getOwnedCardQuantities(userId, ids)).map(o => [o.cardId, o.count])),
  allOwned: async userId => new Map((await CardsDB.getAllOwnedCardIds(userId)).map(o => [o.cardId, o.count])),
  setTradable: CardsDB.setCardTradable,
  sell: async (userId, ids) => {
    const result = await CardsDB.discardUserCards(userId, ids)
    return result.ok ? result : { ok: false, id: result.cardId }
  },
  insufficientUserId: e => e instanceof InsufficientCardError ? e.userId : undefined,
}

export const discotecaItems: ItemKind = {
  what: 'disco',
  emoji: '💽',
  resolve: resolveDiscotecaEntryByIdOrName,
  byIds: async ids => (await DiscotecaDB.getEntriesByIds(ids)).map(e => ({ id: e.id, name: e.name, label: entryLabel(e), imageUrl: e.artworkUrl, rarityName: e.rarityName })),
  owned: async (userId, ids) => new Map((await DiscotecaDB.getOwnedEntryQuantities(userId, ids)).map(o => [o.entryId, o.count])),
  allOwned: async userId => new Map((await DiscotecaDB.getAllOwnedEntryIds(userId)).map(o => [o.entryId, o.count])),
  setTradable: DiscotecaDB.setEntryTradable,
  sell: async (userId, ids) => {
    const result = await DiscotecaDB.sellUserDiscoteca(userId, ids)
    return result.ok ? result : { ok: false, id: result.entryId }
  },
  insufficientUserId: e => e instanceof InsufficientDiscotecaEntryError ? e.userId : undefined,
}
