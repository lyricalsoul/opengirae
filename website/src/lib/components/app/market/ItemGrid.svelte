<script lang="ts">
	import { untrack } from 'svelte';
	import { BlockTitle, Preloader } from 'konsta/svelte';
	import { CheckmarkCircleFill } from 'framework7-icons/svelte';
	import { telegramTrpc } from '$lib/trpc/telegramClient';
	import { createPaginatedList } from '$lib/paginatedList.svelte';
	import { shapeOf } from '$lib/app/shelf.svelte';
	import { isSame, rowKey, type Chosen, type Pickable } from '$lib/app/market.svelte';
	import { fill, t } from '$lib/app/texts';
	import InfiniteScrollSentinel from '../InfiniteScrollSentinel.svelte';
	import LoadError from '../LoadError.svelte';

	let {
		list,
		partner,
		onlyWished = false,
		fits,
		query = '',
		chosen = [],
		empty = t.common.nothingFound,
		onPick,
		onTotal,
	}: {
		list: 'mine' | 'theirs' | 'wishlist' | 'everything';
		partner?: { id: number; name: string };
		onlyWished?: boolean;
		// the rarity i'm giving. with it, the list splits in what trades at once and what the other player has to accept
		fits?: number;
		query?: string;
		chosen?: Chosen[];
		empty?: string;
		onPick: (item: Pickable) => void;
		onTotal?: (total: number) => void;
	} = $props();

	const items = createPaginatedList<Pickable, { rows: Pickable[]; total: number }>(
		(offset) => telegramTrpc.telegram.trades.items.query({ list, partnerId: partner?.id, onlyWished, fits, query: query || undefined, offset }),
		rowKey,
		(result) => { if (!query) onTotal?.(result.total); },
	);

	$effect(() => {
		list; partner?.id; onlyWished; fits; query;
		untrack(items.reset);
	});

	const groups = $derived(fits === undefined
		? [{ title: '', rows: items.items }]
		: [{ title: t.market.atOnce, rows: items.items.filter((i) => i.weight >= fits) }, { title: fill(t.market.needsYes, { name: partner?.name ?? '' }), rows: items.items.filter((i) => i.weight < fits) }].filter((g) => g.rows.length > 0));
</script>

{#if items.resetLoading && items.items.length === 0}
	<div class="flex justify-center p-8"><Preloader /></div>
{:else if items.error && items.items.length === 0}
	<LoadError onRetry={items.reset} />
{:else if items.items.length === 0}
	<div class="p-8 text-center text-black/55 dark:text-white/55">{empty}</div>
{:else}
	{#each groups as group (group.title)}
		{#if group.title}<BlockTitle>{group.title}</BlockTitle>{/if}
		<div class="grid grid-cols-4 items-start gap-2 px-4 py-2 sm:grid-cols-6">
			{#each group.rows as item (rowKey(item))}
				{@const picked = chosen.some((c) => isSame(c, item))}
				<button type="button" aria-pressed={picked} onclick={() => onPick(item)} class="min-w-0 text-left">
					<span class="relative block {shapeOf(item)} overflow-hidden rounded-xl bg-black/5 dark:bg-white/5 {picked ? 'ring-primary ring-3' : ''}">
						{#if item.imageUrl}<img src={item.imageUrl} alt="" loading="lazy" class="h-full w-full object-cover" />{/if}
						{#if picked}<CheckmarkCircleFill class="text-primary absolute top-1 right-1 h-6 w-6 rounded-full bg-white" />{/if}
					</span>
					<span class="mt-1 block truncate text-xs text-black dark:text-white">{item.rarityEmoji} {item.name}</span>
				</button>
			{/each}
		</div>
	{/each}
	<InfiniteScrollSentinel list={items} />
{/if}
