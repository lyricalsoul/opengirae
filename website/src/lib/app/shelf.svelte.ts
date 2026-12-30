import { resolveDisplayEmoji } from '@girae/common/utilities/customEmoji';
import { telegramTrpc } from '#lib/trpc/telegramClient.ts';
import { t } from '#lib/app/texts.ts';
import { assetUrl } from '#lib/app/assets.ts';

export type Kind = 'cards' | 'discoteca';

// a card, or an album or single, which are the ones with a type. card ids and discoteca ids repeat, so the type decides who to ask
export type WishItem = {
	id: number;
	name: string;
	imageUrl: string | null;
	rarityName: string;
	rarityEmoji: string;
	type?: 'album' | 'single';
	artistName?: string;
	appleMusicId?: string;
	customEmoji?: string | null;
};
export type ShelfItem = WishItem & { ownedCount: number; tradable: boolean; inAuction?: boolean };
export type StorefrontItem = WishItem & { subcategoryName?: string | null; subcategoryEmoji?: string | null; price: number; alreadyBought: boolean };
export type Group = { id: number; name: string; subtitle?: string; imageUrl: string | null; owned: number; total: number; isGoal?: boolean };

// one choice for the cards and collections tabs, kept while the app is open
export const shelf = $state<{ kind: Kind; hasDiscoteca: boolean; onFolders: boolean }>({ kind: 'cards', hasDiscoteca: false, onFolders: false });

export async function loadShelf() {
	shelf.hasDiscoteca = await telegramTrpc.telegram.discoteca.enabled.query().catch(() => false);
}

export const kindOf = (item: { type?: string }): Kind => (item.type ? 'discoteca' : 'cards');
export const rarityOf = (item: { rarityName: string }) => (t.cards.rarities as Record<string, string>)[item.rarityName] ?? item.rarityName;
export const wordsFor = (kind: Kind) => (kind === 'discoteca' ? { ...t.cards, ...t.discoteca } : t.cards);
export const shapeOf = (item: { type?: string | null }) => (item.type ? 'aspect-square' : 'aspect-[3/4]');
// only a copy someone has can be marked, so an item they don't have isn't locked
export const isLocked = (item: ShelfItem) => item.ownedCount > 0 && !item.tradable;
export function setTradable(item: ShelfItem, tradable: boolean) {
	item.tradable = tradable;
}
export const emojiOf = (item: { rarityEmoji: string; customEmoji?: string | null }) => resolveDisplayEmoji(item.customEmoji, item.rarityEmoji, false);

// 30 seconds of a single, from apple's public catalog. our own copy is in a folder only the bot can read
export async function clipUrl(appleMusicId: string): Promise<string | undefined> {
	const { results } = await fetch(assetUrl(`https://itunes.apple.com/lookup?id=${encodeURIComponent(appleMusicId)}`)).then((r) => r.json());
	return results[0]?.previewUrl;
}
