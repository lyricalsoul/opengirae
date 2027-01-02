import { tick } from 'svelte';
import { goto } from '$app/navigation';
import { page } from '$app/state';
import { MAX_ITEMS_PER_TRADE_SIDE } from '@girae/database/constants';
import { telegramTrpc } from '#lib/trpc/telegramClient.ts';
import { isSame, type Chosen } from './items.svelte';
import type { Pickable } from './PickItems.svelte';

// on a phone the list is a screen of its own, and the phone's back button leaves it
export function openPicker() {
	if (matchMedia('(max-width: 820px)').matches) {
		if (!page.state.picking) void goto(page.url.href, { state: { picking: true }, shallow: true });
		return;
	}
	// on a computer it's already on the page, so it's pointed at
	void tick().then(() => document.querySelector<HTMLInputElement>('.picker input')?.focus());
}
export const closePicker = () => { if (page.state.picking) history.back(); };

// undefined: this side is full
export function toggled(chosen: Chosen[], item: Pickable): Chosen[] | undefined {
	if (chosen.some((c) => isSame(c, item))) return chosen.filter((c) => !isSame(c, item));
	return chosen.length < MAX_ITEMS_PER_TRADE_SIDE ? [...chosen, { ...item, count: 1 }] : undefined;
}
export const recounted = (chosen: Chosen[], item: Chosen, count: number) => chosen.map((c) => (isSame(c, item) ? { ...c, count } : c));

type Asked = Parameters<typeof telegramTrpc.telegram.trades.items.query>[0];
export const itemsFrom = (where: Pick<Asked, 'list' | 'partnerId' | 'onlyWished' | 'onlyCards' | 'category'>) => (asked: { query?: string; offset: number }) => telegramTrpc.telegram.trades.items.query({ ...where, ...asked });
