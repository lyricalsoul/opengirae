<script lang="ts">
	import { untrack } from 'svelte';
	import { Preloader } from 'konsta/svelte';
	import { telegramTrpc } from '#lib/trpc/telegramClient.ts';
	import { createPaginatedList } from '#lib/paginatedList.svelte.ts';
	import { isSame, rowKey, type Chosen, type Pickable, type Trades } from '#lib/app/market.svelte.ts';
	import { fill, num, t } from '#lib/app/texts.ts';
	import CategoryFilter from '../CategoryFilter.svelte';
	import InfiniteScrollSentinel from '../InfiniteScrollSentinel.svelte';
	import LoadError from '../LoadError.svelte';
	import PickTile from '../PickTile.svelte';

	let {
		list,
		partner,
		onlyWished = false,
		query = '',
		chosen = [],
		empty = t.common.nothingFound,
		onPick,
		onTotal,
	}: {
		list: 'mine' | 'theirs' | 'wishlist' | 'everything';
		partner?: { id: number; name: string };
		onlyWished?: boolean;
		query?: string;
		chosen?: Chosen[];
		empty?: string;
		onPick: (item: Pickable) => void;
		onTotal?: (total: number) => void;
	} = $props();

	let categories = $state<Trades['categories']>([]);
	let category = $state<number | null>();
	const source = $derived({ list, partnerId: partner?.id, onlyWished, query: query || undefined });

	const items = createPaginatedList<Pickable, { rows: Pickable[]; total: number }>(
		(offset) => telegramTrpc.telegram.trades.items.query({ ...source, category: category === null ? 'discoteca' : category, offset }),
		rowKey,
		(result) => { if (!query && category === undefined) onTotal?.(result.total); },
	);

	$effect(() => {
		source; category;
		untrack(items.reset);
	});

	$effect(() => {
		let stale = false;
		telegramTrpc.telegram.trades.categories.query(source).then((result) => {
			if (stale) return;
			categories = result;
			if (!result.some((c) => c.id === category)) category = undefined;
		}).catch(() => {});
		return () => (stale = true);
	});
</script>

<CategoryFilter {categories} bind:value={category} />

{#if items.resetLoading && items.items.length === 0}
	<div class="flex justify-center p-8"><Preloader /></div>
{:else if items.error && items.items.length === 0}
	<LoadError onRetry={items.reset} />
{:else if items.items.length === 0}
	<div class="p-8 text-center text-black/55 dark:text-white/55">{empty}</div>
{:else}
	<div class="grid grid-cols-4 items-start gap-2 px-4 py-2 sm:grid-cols-6 lg:grid-cols-[repeat(auto-fill,minmax(5.5rem,1fr))]">
		{#each items.items as item (rowKey(item))}
			<PickTile {item} picked={chosen.some((c) => isSame(c, item))} note={list === 'mine' ? fill(t.market.youHave, { count: num(item.owned) }) : ''} onPick={() => onPick(item)} />
		{/each}
	</div>
	<InfiniteScrollSentinel list={items} />
{/if}
