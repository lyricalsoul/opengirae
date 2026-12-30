<script lang="ts">
	import { assetUrl } from '#lib/app/assets.ts';
	import { Page, Navbar, NavbarBackLink, List, ListItem, Preloader, Block, Button, BlockTitle } from 'konsta/svelte';
	import { telegramTrpc } from '#lib/trpc/telegramClient.ts';
	import { createPaginatedList } from '#lib/paginatedList.svelte.ts';
	import { shapeOf } from '#lib/app/shelf.svelte.ts';
	import type { Chosen, Screen, Trades } from '#lib/app/market.svelte.ts';
	import { t } from '#lib/app/texts.ts';
	import InfiniteScrollSentinel from '../InfiniteScrollSentinel.svelte';
	import LoadError from '../LoadError.svelte';

	type Holder = Trades['whoHas']['rows'][number];

	let { item, onBack, onOpen }: { item: Chosen; onBack: () => void; onOpen: (screen: Screen) => void } = $props();

	const holders = createPaginatedList<Holder, { rows: Holder[]; total: number }>(
		(offset) => telegramTrpc.telegram.trades.whoHas.query({ item: { cardId: item.cardId, entryId: item.entryId }, offset }),
		(row) => row.userId,
	);
	holders.reset();
</script>

<Page class="pb-safe-24">
	<Navbar title={item.name}>
		{#snippet left()}<NavbarBackLink onclick={onBack} />{/snippet}
	</Navbar>

	{#if item.imageUrl}
		<img src={assetUrl(item.imageUrl)} alt={item.name} class="{shapeOf(item)} mx-auto mt-4 w-32 rounded-xl object-cover" />
	{/if}

	{#if holders.resetLoading}
		<div class="flex justify-center p-8"><Preloader /></div>
	{:else if holders.error && holders.items.length === 0}
		<LoadError onRetry={holders.reset} />
	{:else if holders.items.length === 0}
		<Block class="text-center text-black/55 dark:text-white/55">
			<p class="mb-4">{t.market.nobodyTrading}</p>
			<Button rounded onClick={() => onOpen({ name: 'new', want: item })}>{t.market.announce}</Button>
		</Block>
	{:else}
		<BlockTitle>{t.market.whoHas}</BlockTitle>
		<List strong inset>
			{#each holders.items as holder (holder.userId)}
				<ListItem
					link
					title={holder.name}
					subtitle={holder.listingId ? t.market.hasListing : t.market.onTheirList}
					onClick={() => onOpen({ name: 'trade', partnerId: holder.userId, listingId: holder.listingId ?? undefined, want: item })}
				/>
			{/each}
		</List>
		<InfiniteScrollSentinel list={holders} />
	{/if}
</Page>
