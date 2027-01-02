import { goto, refreshAll } from '$app/navigation';
import { itemKey, type TradeItem } from '@girae/database/tradeRules';
import { fill } from '@girae/i18n';
import { keyOf } from '../keys';

type Ids = Pick<TradeItem, 'cardId' | 'entryId'>;
export type Thing = Ids & { name: string; imageUrl: string | null; rarityName: string };
// owned is how many copies whoever gives it has
export type Chosen = Thing & { count: number; owned: number };

// card ids and entry ids overlap, and a list needs one number for each row
export const rowKey = (i: Ids) => i.cardId ?? -i.entryId!;
export const addressOf = (i: Ids) => (i.cardId !== null ? keyOf('cards', i.cardId) : keyOf('discoteca', i.entryId!));
export const isSame = (a: Ids, b: Ids) => itemKey(a) === itemKey(b);
export const toItem = ({ cardId, entryId, count }: TradeItem): TradeItem => ({ cardId, entryId, count });

// `how` is the text that puts the last one in: "{first} e {last}"
export function namesOf(items: { name: string; count?: number }[], how: '{first} e {last}' | '{first} ou {last}' | '{first} and {last}' | '{first} or {last}'): string {
	const names = items.map((i) => `${i.name}${(i.count ?? 1) > 1 ? ` (${i.count}×)` : ''}`);
	return names.length < 2 ? (names[0] ?? '') : fill(how, { first: names.slice(0, -1).join(', '), last: names.at(-1)! });
}

// what the last change did. it stays when the change leads to another page
export const news = $state({ said: '' });
// one change at a time. `to` is where to go when it's done
export function deals(failed: () => string) {
	let busy = $state(false);
	return {
		get busy() { return busy; },
		async run(work: () => Promise<{ said: string; to?: string }>) {
			if (busy) return;
			busy = true;
			news.said = '';
			try {
				const { said, to } = await work();
				if (to) await goto(to, { refreshAll: true });
				else await refreshAll();
				news.said = said;
			} catch {
				news.said = failed();
			} finally {
				busy = false;
			}
		},
	};
}
