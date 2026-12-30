<script lang="ts" generics="Row extends AuctionListItem">
	import type { Snippet } from 'svelte';
	import { Page, Navbar, NavbarBackLink, Preloader } from 'konsta/svelte';
	import type { createPaginatedList } from '#lib/paginatedList.svelte.ts';
	import type { AuctionListItem } from '#lib/auction.ts';
	import InfiniteScrollSentinel from './InfiniteScrollSentinel.svelte';
	import AuctionBalanceBadge from './AuctionBalanceBadge.svelte';
	import LoadError from './LoadError.svelte';

	let {
		title,
		empty,
		auctions,
		onBack,
		children,
	}: {
		title: string;
		empty: string;
		auctions: ReturnType<typeof createPaginatedList<Row, { rows: Row[]; total: number }>>;
		onBack: () => void;
		children: Snippet;
	} = $props();
</script>

<Page class="pb-safe-24">
	<Navbar {title}>
		{#snippet left()}
			<NavbarBackLink onclick={onBack} />
		{/snippet}
		{#snippet right()}
			<AuctionBalanceBadge />
		{/snippet}
	</Navbar>

	{#if auctions.resetLoading}
		<div class="flex justify-center p-8"><Preloader /></div>
	{:else if auctions.error && auctions.items.length === 0}
		<LoadError onRetry={auctions.reset} />
	{:else if auctions.items.length === 0}
		<div class="p-8 text-center text-black/55 dark:text-white/55">{empty}</div>
	{:else}
		{@render children()}
		<InfiniteScrollSentinel list={auctions} />
	{/if}
</Page>
