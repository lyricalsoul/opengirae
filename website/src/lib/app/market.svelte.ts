import type { inferRouterOutputs } from '@trpc/server';
import type { Router } from '#lib/trpc/router.ts';
import { itemKey, type TradeItem } from '@girae/database/tradeRules';
import { telegramTrpc } from '#lib/trpc/telegramClient.ts';
import type { WishItem } from '#lib/app/shelf.svelte.ts';
import { fill, t } from '#lib/app/texts.ts';

export type Trades = inferRouterOutputs<Router>['telegram']['trades'];
export type Pickable = Trades['items']['rows'][number];
export type Counted = Omit<Trades['listings'][number]['give'][number], 'rarityName'>;
// owned is how many copies whoever gives it has
export type Chosen = Counted & { owned: number; wished?: boolean };

export type Screen =
	| { name: 'offers' }
	| { name: 'listings' }
	| { name: 'new'; want?: Chosen }
	| { name: 'item'; item: Chosen }
	| { name: 'trade'; partnerId?: number; listingId?: number; offerId?: number; want?: Chosen };

// `open` is what a link or another tab asked for, the tab takes it when it mounts
export const market = $state<{ enabled: boolean; open?: 'home' | Screen }>({ enabled: false });

export async function loadMarket() {
	market.enabled = await telegramTrpc.telegram.trades.enabled.query().catch(() => false);
}

// from the sheet of a card or album, on any tab
export function findTrade({ id, name, imageUrl, rarityEmoji, type, artistName }: WishItem) {
	market.open = { name: 'item', item: { cardId: type ? null : id, entryId: type ? id : null, name, imageUrl, rarityEmoji, weight: 0, type: type ?? null, artistName: artistName ?? null, count: 1, owned: 1 } };
}

type Ids = Pick<TradeItem, 'cardId' | 'entryId'>;
// card ids and entry ids overlap, and a list needs one number for each row
export const rowKey = (item: Ids) => item.cardId ?? -item.entryId!;
export const isSame = (a: Ids, b: Ids) => itemKey(a) === itemKey(b);
export const toItem = ({ cardId, entryId, count }: TradeItem): TradeItem => ({ cardId, entryId, count });

export const nameOf = (item: { rarityEmoji: string; name: string; count?: number }) => `${item.rarityEmoji} ${item.name}${(item.count ?? 1) > 1 ? ` (${item.count}x)` : ''}`;
export function joined(names: string[], how: typeof t.market.and | typeof t.market.or = t.market.and): string {
	return names.length < 2 ? (names[0] ?? '') : fill(how, { first: names.slice(0, -1).join(', '), last: names.at(-1)! });
}
export const namesOf = (items: Parameters<typeof nameOf>[0][]) => joined(items.map(nameOf));

export const refusal = (reason: keyof typeof t.market.refusals) => t.market.refusals[reason];
