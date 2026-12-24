<script lang="ts">
	import { untrack } from 'svelte';
	import { Preloader } from 'konsta/svelte';
	import { CheckmarkCircleFill } from 'framework7-icons/svelte';
	import { telegramTrpc } from '$lib/trpc/telegramClient';
	import { createPaginatedList } from '$lib/paginatedList.svelte';
	import { shapeOf } from '$lib/app/shelf.svelte';
	import { isSame, rowKey, type Chosen, type Pickable, type Trades } from '$lib/app/market.svelte';
	import { fill, num, t } from '$lib/app/texts';
	import CategoryFilter from '../CategoryFilter.svelte';
	import InfiniteScrollSentinel from '../InfiniteScrollSentinel.svelte';
	import LoadError from '../LoadError.svelte';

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
	<div class="grid grid-cols-4 items-start gap-2 px-4 py-2 sm:grid-cols-6">
		{#each items.items as item (rowKey(item))}
			{@const picked = chosen.some((c) => isSame(c, item))}
			<button type="button" aria-pressed={picked} onclick={() => onPick(item)} class="min-w-0 text-left">
				<span class="relative block {shapeOf(item)} overflow-hidden rounded-xl bg-black/5 dark:bg-white/5 {picked ? 'ring-primary ring-3' : ''}">
					{#if item.imageUrl}<img src={item.imageUrl} alt="" loading="lazy" class="h-full w-full object-cover" />{/if}
					{#if picked}<CheckmarkCircleFill class="text-primary absolute top-1 right-1 h-6 w-6 rounded-full bg-white" />{/if}
				</span>
				<span class="mt-1 block truncate text-xs text-black dark:text-white">{item.rarityEmoji} {item.name}</span>
				{#if list === 'mine'}<span class="block truncate text-xs text-black/55 dark:text-white/55">{fill(t.market.youHave, { count: num(item.owned) })}</span>{/if}
			</button>
		{/each}
	</div>
	<InfiniteScrollSentinel list={items} />
{/if}
