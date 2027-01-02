<script lang="ts">
	import { page } from '$app/state';
	import { MAX_ITEMS_PER_TRADE_SIDE } from '@girae/database/constants';
	import { LISTING_DAYS, MAX_COPIES_PER_ITEM } from '@girae/database/tradeRules';
	import { fill, plural, type Locale } from '@girae/i18n';
	import { HTML_LANG, localized, type SiteTexts } from '#lib/i18n.ts';
	import type { View } from '#lib/server/player/market.ts';
	import { telegramTrpc } from '#lib/trpc/telegramClient.ts';
	import Item from './Item.svelte';
	import { deals, namesOf, news, rowKey, toItem, type Chosen } from './items.svelte';
	import { closePicker, itemsFrom, openPicker, recounted, toggled } from './pick';
	import PickItems, { type Pickable } from './PickItems.svelte';
	import Workbench from './Workbench.svelte';

	let { shown }: { shown: Extract<View<'announce'>, { kind: 'trade' }> } = $props();
	const locale = $derived(page.data.locale as Locale);
	const t = $derived((page.data.site as SiteTexts).market);
	const num = (n: number) => n.toLocaleString(HTML_LANG[locale]);
	const { troco, wishlist } = $derived(shown.shelf);

	// nothing picked on a side: anything on that list will do
	// svelte-ignore state_referenced_locally
	let want = $state<Chosen[]>(shown.want ? [shown.want] : []);
	let give = $state<Chosen[]>([]);
	// which side the list is for
	let filling = $state<'want' | 'give'>('want');
	const chosen = $derived(filling === 'give' ? give : want);
	const set = (items: Chosen[]) => { if (filling === 'give') give = items; else want = items; };
	const pick = (side: typeof filling) => {
		filling = side;
		openPicker();
	};
	const toggle = (item: Pickable) => {
		const next = toggled(chosen, item);
		news.said = next ? '' : fill(t.maxPerSide, { max: MAX_ITEMS_PER_TRADE_SIDE });
		if (next) set(next);
	};
	const sources = $derived(filling === 'give'
		? [{ text: t.yourList, empty: t.emptyTroco, load: itemsFrom({ list: 'mine' }) }, { text: t.allYours, empty: t.haveNone, load: itemsFrom({ list: 'owned' }) }]
		: [
			{ text: t.fromWishlist, empty: t.making.emptyWishlist, load: itemsFrom({ list: 'wishlist' }) },
			{ text: t.everything, empty: t.typeToSearch, search: t.typeToSearch, load: itemsFrom({ list: 'everything' }) },
		]);

	const ready = $derived(!shown.isPrivate && (want.length > 0 || !!wishlist.total) && (give.length > 0 || troco.total !== 0));
	const act = deals(() => t.failed);
	const publish = () => act.run(async () => {
		const result = await telegramTrpc.telegram.trades.publish.mutate({ givesTroco: !give.length, wantsWishlist: !want.length, give: give.map(toItem), options: want.length ? [want.map(toItem)] : [] });
		if (!result.ok) return { said: t.refusals[result.reason] };
		const { matches } = result;
		return { said: matches ? fill(plural(locale, t.making.publishedMatches, matches), { count: num(matches) }) : t.making.published, to: localized('/beta/mercado/anuncios', locale) };
	});
</script>

{#snippet part(side: 'want' | 'give', title: string, items: Chosen[], list: typeof troco, any: string, empty: string, only: string, whole: string)}
	<section class={side}>
		<h2>{title}</h2>
		<div class="things">
			{#if items.length}
				<button aria-label="{t.change}: {namesOf(items, t.and)}" onclick={() => pick(side)}>{#each items as item (rowKey(item))}<Item {item} count={item.count} />{/each}</button>
				<p>{namesOf(items, t.and)}</p>
			{:else}
				{#if list.total}<div>{#each list.items as item (rowKey(item))}<Item {item} />{/each}</div>{/if}
				<p>{list.total ? any : empty}</p>
			{/if}
		</div>
		<div class="links">
			<button class="link" onclick={() => pick(side)}>{items.length ? t.change : only}</button>
			{#if items.length && list.total}<button class="link" onclick={() => { if (side === 'give') give = []; else want = []; }}>{whole}</button>{/if}
		</div>
	</section>
{/snippet}

<Workbench>
	{#snippet picker()}
		{#key filling === 'give'}
			<PickItems title={filling === 'give' ? t.pickGive : t.making.what} search={t.search} {sources} {chosen} ontoggle={toggle}
				oncount={{ max: (i) => (filling === 'give' ? i.owned : MAX_COPIES_PER_ITEM), set: (i, n) => set(recounted(chosen, i, n)) }} done={{ text: t.done, run: closePicker }} />
		{/key}
	{/snippet}
	<div class="ad">
		{@render part('want', t.youWant, want, wishlist, fill(plural(locale, t.making.anyOfWishlist, wishlist.total ?? 0), { count: num(wishlist.total ?? 0) }), t.making.emptyWishlist, t.making.askOnly, t.making.useWishlist)}
		<div class="bar"><button class="btn pink" onclick={publish} disabled={!ready || act.busy}>{t.making.publish}</button><span>{shown.isPrivate ? t.refusals.private : fill(t.making.note, { days: num(LISTING_DAYS) })}</span></div>
		{@render part('give', t.youGive, give, troco, fill(plural(locale, t.making.anyOfTroco, troco.total ?? 0), { count: num(troco.total ?? 0) }), t.emptyTroco, t.making.onlySome, t.making.useTroco)}
	</div>
</Workbench>

<style>
	.ad {
		display: grid;
		grid-template-rows: auto auto 1fr;
		color: var(--ink);
	}
	section {
		padding: 1.6rem 2.5rem;
	}
	.want {
		background: var(--cyan);
	}
	.give {
		background: var(--yellow);
	}
	h2 {
		font-size: 1.9rem;
		line-height: 1.1;
	}
	.things {
		--w: 9.2rem;
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 1rem 1.3rem;
		margin-top: 1rem;
		font-weight: 800;
		font-size: 1.15rem;
	}
	.things > button,
	.things > div {
		display: flex;
	}
	.things :global(.item) {
		width: var(--w);
	}
	.things :global(.item + .item) {
		margin-left: -4.6rem;
		rotate: 5deg;
	}
	.things p {
		flex: 1 1 11rem;
		overflow-wrap: anywhere;
	}
	.links {
		display: flex;
		flex-wrap: wrap;
		gap: 0.4rem 1.4rem;
		margin-top: 0.8rem;
	}
	.bar {
		display: flex;
		align-items: center;
		gap: 1rem;
		padding: 0.9rem 2.5rem;
		background: var(--ink);
		color: #fff;
		font-weight: 600;
		font-size: 1.05rem;
		line-height: 1.25;
	}
	.bar .btn {
		flex: none;
	}
	.btn:disabled {
		opacity: 0.6;
	}
	@media (max-width: 820px) {
		section {
			padding: 1.1rem 1.25rem 1.2rem;
		}
		h2 {
			font-size: 1.45rem;
		}
		.things {
			--w: 6.4rem;
			gap: 0.7rem 1rem;
			margin-top: 0.8rem;
			font-size: 1rem;
		}
		.things :global(.item + .item) {
			margin-left: -3.6rem;
		}
		.things p {
			flex-basis: 8rem;
		}
		.bar {
			padding: 0.7rem 1.25rem;
			font-size: 0.9375rem;
		}
		.bar .btn {
			min-height: 2.9rem;
			padding: 0 1rem;
			font-size: 1.05rem;
		}
	}
</style>
