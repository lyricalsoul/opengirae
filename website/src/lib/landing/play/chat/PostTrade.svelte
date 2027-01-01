<script lang="ts">
	import { page } from '$app/state';
	import { MAX_ITEMS_PER_TRADE_SIDE } from '@girae/database/constants';
	import { fill } from '@girae/i18n';
	import type { SiteTexts } from '#lib/i18n.ts';
	import { isSame, type Chosen } from '../market/items.svelte';
	import { itemsFrom, toggled } from '../market/pick';
	import PickItems, { type Pickable } from '../market/PickItems.svelte';

	// `categoryId`: a room of a category only takes its cards
	let { send, categoryId, onpost, onclose }: { send: string; categoryId?: number; onpost: (offers: Chosen[], wants: Chosen[]) => void; onclose: () => void } = $props();
	const site = $derived(page.data.site as SiteTexts);
	const t = $derived(site.chat.post);

	type Side = 'offers' | 'wants';
	const chosen = $state<Record<Side, Chosen[]>>({ offers: [], wants: [] });
	let side = $state<Side>('offers');
	let full = $state(false);
	const toggle = (item: Pickable) => {
		const next = toggled(chosen[side], item);
		full = !next;
		if (!next) return;
		chosen[side] = next;
		// the same card can't be on both
		const other = side === 'offers' ? 'wants' : 'offers';
		chosen[other] = chosen[other].filter((c) => !isSame(c, item));
	};
	const where = $derived({ onlyCards: true, category: categoryId });
	const sources = $derived(side === 'offers'
		? [{ text: '', empty: t.noneOffered, load: itemsFrom({ list: 'mine', ...where }) }]
		: [
			{ text: site.market.fromWishlist, empty: t.noneWished, load: itemsFrom({ list: 'wishlist', ...where }) },
			{ text: site.market.everything, empty: site.market.typeToSearch, search: site.market.typeToSearch, load: itemsFrom({ list: 'everything', ...where }) },
		]);
	let panel = $state<HTMLElement>();
	$effect(() => panel?.focus());
</script>

<svelte:window onkeydown={(e) => { if (e.key === 'Escape') onclose(); }} />

<div class="panel" role="dialog" aria-label={t.title} tabindex="-1" bind:this={panel}>
	<div class="list">
		{#key side}
			<PickItems title={t.title} search={t.search} {sources} chosen={chosen[side]} ontoggle={toggle} copies={side === 'offers'}>
				<div class="sides">
					{#each ['offers', 'wants'] as const as s (s)}<button aria-pressed={s === side} onclick={() => { side = s; full = false; }}>{t[s]}{#if chosen[s].length}<i>{chosen[s].length}</i>{/if}</button>{/each}
				</div>
			</PickItems>
		{/key}
	</div>
	<div class="end">
		<button class="btn" disabled={!chosen.offers.length && !chosen.wants.length} onclick={() => onpost(chosen.offers, chosen.wants)}>{send}</button>
		<button class="link" onclick={onclose}>{t.cancel}</button>
		<span role="status">{full ? fill(t.max, { max: MAX_ITEMS_PER_TRADE_SIDE }) : ''}</span>
	</div>
</div>

<style>
	.panel {
		--fg: #120e16;
		--bg: #fff;
		position: absolute;
		inset: auto 0 0;
		z-index: 4;
		display: grid;
		grid-template-rows: minmax(0, 1fr) auto;
		max-height: 100%;
		border-top: 4px solid var(--ink);
		background: #ff94dc;
		color: var(--ink);
		outline: none;
	}
	.list {
		overflow-y: auto;
		padding: 1.1rem 1.75rem 0;
	}
	.list :global(.picker) {
		padding-bottom: 0;
	}
	.list :global(.picker > h2) {
		margin-bottom: 0.4rem;
		font: italic 900 1.9rem/1.1 'Girae Title', 'Girae Text', Arial, sans-serif;
	}
	.list :global(.grid) {
		grid-template-columns: repeat(auto-fill, minmax(6.4rem, 1fr));
		max-height: 24rem;
	}
	.list :global(.grid button[aria-pressed='true'] > .item) {
		outline-color: var(--ink);
	}
	.list :global(.kinds button[aria-pressed='true']) {
		box-shadow: inset 0 -4px 0 0 var(--ink);
	}
	.sides {
		display: grid;
		grid-template-columns: 1fr 1fr;
		margin-bottom: 0.9rem;
		border-bottom: 3px solid var(--ink);
	}
	.sides button {
		min-height: 2.9rem;
		font-weight: 900;
		font-size: 1.15rem;
	}
	.sides [aria-pressed='true'] {
		box-shadow: inset 0 -6px 0 0 var(--ink);
	}
	i {
		margin-left: 0.4rem;
		padding: 0.05rem 0.45rem;
		border-radius: 1rem;
		background: var(--ink);
		color: #fff;
		font-style: normal;
		font-size: 0.9rem;
	}
	.end {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.4rem 1.2rem;
		padding: 0.8rem 1.75rem;
		font-weight: 700;
	}
	.btn {
		min-height: 2.9rem;
		border-width: 3px;
		font-size: 1.1rem;
	}
	.btn:disabled {
		opacity: 0.6;
	}
	@media (max-width: 820px) {
		.list,
		.end {
			padding-inline: 1.25rem;
		}
		.list :global(.grid) {
			max-height: none;
		}
	}
</style>
