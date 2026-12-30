<script lang="ts">
	import type { Snippet } from 'svelte';
	import { Page, Navbar, Link, Searchbar, List, ListItem, BlockTitle, BlockFooter, Block, Preloader } from 'konsta/svelte';
	import { telegramTrpc } from '#lib/trpc/telegramClient.ts';
	import { createPaginatedList } from '#lib/paginatedList.svelte.ts';
	import { debounced } from '#lib/debounced.svelte.ts';
	import { namesOf, type Screen, type Trades } from '#lib/app/market.svelte.ts';
	import { fill, num, pick, t } from '#lib/app/texts.ts';
	import InfiniteScrollSentinel from '../InfiniteScrollSentinel.svelte';
	import LoadError from '../LoadError.svelte';
	import ItemGrid from './ItemGrid.svelte';
	import TradeSides from './TradeSides.svelte';
	import { assetUrl } from '#lib/app/assets.ts';
	import { saved, wide } from '#lib/app/wide.svelte.ts';
	import { shapeOf } from '#lib/app/shelf.svelte.ts';

	type Row = Trades['market'][number];

	const PAGE_SIZE = 10;

	// `screen` is what is open beside it, on a computer
	let { switcher, screen, onOpen }: { switcher: Snippet; screen?: Screen; onOpen: (screen: Screen) => void } = $props();
	const openTrade = $derived(screen?.name === 'trade' ? screen : undefined);

	let query = $state('');
	const search = debounced(() => query.trim());
	let home = $state<Trades['home']>();
	let offers = $state<Trades['offers']['rows']>([]);
	// asked again after each answer, because on a computer it stays on the screen
	$effect(() => {
		saved.times;
		telegramTrpc.telegram.trades.home.query().then((result) => (home = result)).catch(() => {});
		if (!wide.current) return;
		telegramTrpc.telegram.trades.offers.query({ box: 'received', offset: 0 }).then(({ rows }) => (offers = rows.filter((offer) => offer.status === 'waiting'))).catch(() => {});
	});

	// neither list knows its size: one more than what came keeps it asking for the next page
	const wished = createPaginatedList<Row, { rows: Row[]; total: number }>(async (offset) => {
		const rows = await telegramTrpc.telegram.trades.market.query({ offset });
		return { rows, total: offset + rows.length + (rows.length === PAGE_SIZE ? 1 : 0) };
	}, (row) => row.listingId);

	let before: number | null | undefined;
	const others = createPaginatedList<Row, { rows: Row[]; total: number }>(async (offset) => {
		if (offset === 0) before = undefined;
		let rows: Row[] = [];
		// a stretch of listings may have none i can answer
		while (rows.length === 0 && before !== null) {
			const page = await telegramTrpc.telegram.trades.others.query({ before });
			rows = page.rows;
			before = page.next;
		}
		return { rows, total: offset + rows.length + (before === null ? 0 : 1) };
	}, (row) => row.listingId);

	wished.reset();
	others.reset();

	const loading = $derived(wished.resetLoading || others.resetLoading);
	const showOthers = $derived(!wished.hasMore && !wished.loading);

	function sideOf({ items, total }: Row['give']) {
		return { items, label: total === null || total <= 1 ? namesOf(items) : fill(t.market.chooseOne, { count: num(total) }) };
	}
</script>

{#snippet rows(list: Row[])}
	{#each list as row (row.listingId)}
		<div class="px-4 pb-4">
			<div class="flex items-baseline justify-between gap-3 px-1 pb-1">
				<span class="truncate font-semibold text-black dark:text-white">{row.name}</span>
				{#if row.receives > 0}<span class="shrink-0 text-sm text-black/55 dark:text-white/55">{fill(t.market.hasWished, { count: num(row.receives) })}</span>{/if}
			</div>
			<button type="button" class="block w-full lg:cursor-pointer lg:rounded-3xl {openTrade?.listingId === row.listingId ? 'ring-primary ring-3' : ''}" aria-label={fill(t.market.tradeWith, { name: row.name })} onclick={() => onOpen({ name: 'trade', listingId: row.listingId })}>
				<TradeSides give={sideOf(row.give)} receive={sideOf(row.receive)} />
			</button>
		</div>
	{/each}
{/snippet}

<Page class="pb-safe-24">
	<Navbar title={t.market.title}>
		{#snippet right()}<Link onClick={() => onOpen({ name: 'new' })}>{t.market.announce}</Link>{/snippet}
		{#snippet subnavbar()}
			<Searchbar value={query} onInput={(e: Event) => (query = (e.target as HTMLInputElement).value)} onClear={() => (query = '')} placeholder={t.market.search} />
		{/snippet}
	</Navbar>

	{#if search.current}
		<ItemGrid list="everything" query={search.current} onPick={(item) => onOpen({ name: 'item', item: { ...item, count: 1, owned: 1 } })} />
	{:else}
		{@render switcher()}
		<List strong inset class="my-4!">
			<ListItem link title={t.market.offers} subtitle={home?.waiting ? fill(pick(t.market.waiting, home.waiting), { count: home.waiting }) : t.market.noOffersYet} onClick={() => onOpen({ name: 'offers' })} />
			<ListItem link title={t.market.listings} subtitle={home?.listings ? fill(pick(t.market.openCount, home.listings), { count: home.listings }) : t.market.noneOpen} onClick={() => onOpen({ name: 'listings' })} />
		</List>
		{#if wide.current && offers.length > 0}
			<List strong inset class="my-4!">
				{#each offers as offer (offer.id)}
					<ListItem
						link
						chevron={false}
						class={openTrade?.offerId === offer.id ? 'bg-primary/15' : ''}
						title={offer.otherName}
						text={fill(t.market.summary, { given: namesOf(offer.to), picked: namesOf(offer.from) })}
						onClick={() => onOpen({ name: 'trade', offerId: offer.id })}
					>
						{#snippet media()}
							<div class="flex w-17 items-center justify-center">
								{#each [offer.to[0], offer.from[0]] as item, i (i)}
									{#if item?.imageUrl}<img src={assetUrl(item.imageUrl)} alt="" class="{shapeOf(item)} w-10 {i ? '-ml-4' : ''} shrink-0 rounded-md object-cover shadow" />{/if}
								{/each}
							</div>
						{/snippet}
					</ListItem>
				{/each}
			</List>
		{/if}

		{#if loading}
			<div class="flex justify-center p-8"><Preloader /></div>
		{:else if wished.error && wished.items.length === 0}
			<LoadError onRetry={() => { wished.reset(); others.reset(); }} />
		{:else}
			{#if wished.items.length > 0}
				<BlockTitle class="mb-3!">{t.market.haveWished}</BlockTitle>
				{@render rows(wished.items)}
				<InfiniteScrollSentinel list={wished} />
			{:else if others.items.length > 0}
				<BlockFooter class="mt-0!">{t.market.nobodyHas}</BlockFooter>
			{/if}
			{#if showOthers}
				{#if others.items.length > 0}
					<BlockTitle class="mb-3!">{t.market.wantYours}</BlockTitle>
					{@render rows(others.items)}
				{:else if wished.items.length === 0 && !others.error}
					<Block class="text-center text-black/55 dark:text-white/55">{t.market.empty}</Block>
				{/if}
				<InfiniteScrollSentinel list={others} />
			{/if}
		{/if}
	{/if}
</Page>
