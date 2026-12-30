<script lang="ts">
	import type { Snippet } from 'svelte';
	import { Page, Navbar, Searchbar, Preloader, BlockTitle } from 'konsta/svelte';
	import { telegramTrpc } from '#lib/trpc/telegramClient.ts';
	import { createPaginatedList } from '#lib/paginatedList.svelte.ts';
	import { debounced } from '#lib/debounced.svelte.ts';
	import AuctionRows from './AuctionRows.svelte';
	import CategoryAuctionsView from './CategoryAuctionsView.svelte';
	import InfiniteScrollSentinel from './InfiniteScrollSentinel.svelte';
	import AuctionDetailView from './AuctionDetailView.svelte';
	import MyAuctionsView from './MyAuctionsView.svelte';
	import MyBidsView from './MyBidsView.svelte';
	import AuctionBalanceBadge from './AuctionBalanceBadge.svelte';
	import LoadError from './LoadError.svelte';
	import { createClock } from '#lib/clock.svelte.ts';
	import type { AuctionListItem } from '#lib/auction.ts';
	import { t } from '#lib/app/texts.ts';
	import { topbar, wide } from '#lib/app/wide.svelte.ts';
	import SidePanel from './SidePanel.svelte';

	type Section = { categoryId: number; categoryName: string; categoryEmoji: string; total: number; auctions: AuctionListItem[] };

	const PAGE_SIZE = 10;

	// the switch between trades and auctions, while the trade market is open
	let { initialAuctionId, switcher }: { initialAuctionId?: number; switcher?: Snippet } = $props();

	let searchQuery = $state('');
	const search = debounced(() => searchQuery);
	let selectedId = $state<number | undefined>(initialAuctionId);
	let detailCategory = $state<{ categoryId: number; categoryName: string } | undefined>(undefined);
	let myAuctionsOpen = $state(false);
	let myBidsOpen = $state(false);
	const clock = createClock();

	const sections = createPaginatedList<Section, { rows: Section[]; total: number }>((offset) =>
		telegramTrpc.telegram.auctions.byCategory.query({ query: search.current || undefined, limit: PAGE_SIZE, offset }),
		(section) => section.categoryId,
	);

	$effect(() => {
		search.current;
		sections.reset();
	});

	function onBack() {
		detailCategory = undefined;
		sections.reset();
	}
</script>

{#snippet detail()}
	{#key selectedId}<AuctionDetailView auctionId={selectedId!} onBack={() => (selectedId = undefined)} onChanged={() => sections.reset()} />{/key}
{/snippet}

{#if selectedId && !wide.current}
	{@render detail()}
{:else if detailCategory}
	<CategoryAuctionsView
		categoryId={detailCategory.categoryId}
		categoryName={detailCategory.categoryName}
		{onBack}
		onOpenAuction={(id) => (selectedId = id)}
	/>
{:else if myAuctionsOpen}
	<MyAuctionsView onBack={() => (myAuctionsOpen = false)} onOpenAuction={(id) => (selectedId = id)} />
{:else if myBidsOpen}
	<MyBidsView onBack={() => (myBidsOpen = false)} onOpenAuction={(id) => (selectedId = id)} />
{:else}
	<Page class="pb-safe-24">
		<Navbar {...topbar} title={switcher ? t.market.title : t.auctions.title}>
			{#snippet right()}
				<AuctionBalanceBadge />
			{/snippet}
			{#snippet subnavbar()}
				<Searchbar
					value={searchQuery}
					onInput={(e: Event) => (searchQuery = (e.target as HTMLInputElement).value)}
					onClear={() => (searchQuery = '')}
					placeholder={t.auctions.search}
				/>
			{/snippet}
		</Navbar>

		{@render switcher?.()}
		<div class="flex gap-2 px-4 pt-4 lg:max-w-96">
			<button
				type="button"
				onclick={() => (myAuctionsOpen = true)}
				class="flex-1 rounded-full bg-black/5 px-4 py-2 text-center text-sm font-semibold text-black dark:bg-white/10 dark:text-white"
			>
				{t.auctions.mine}
			</button>
			<button
				type="button"
				onclick={() => (myBidsOpen = true)}
				class="flex-1 rounded-full bg-black/5 px-4 py-2 text-center text-sm font-semibold text-black dark:bg-white/10 dark:text-white"
			>
				{t.auctions.bids}
			</button>
		</div>

		{#if sections.resetLoading}
			<div class="flex justify-center p-8"><Preloader /></div>
		{:else if sections.error && sections.items.length === 0}
			<LoadError onRetry={sections.reset} />
		{:else if sections.items.length === 0}
			<div class="p-8 text-center text-black/55 dark:text-white/55">
				{searchQuery ? t.auctions.emptySearch : t.auctions.empty}
			</div>
		{:else}
			{#each sections.items as section (section.categoryId)}
				<BlockTitle>{section.categoryEmoji} {section.categoryName}</BlockTitle>
				<AuctionRows
					auctions={section.auctions}
					now={clock.now}
					onOpen={(id) => (selectedId = id)}
					onSeeMore={section.total > section.auctions.length
						? () => (detailCategory = { categoryId: section.categoryId, categoryName: section.categoryName })
						: undefined}
				/>
			{/each}
			<InfiniteScrollSentinel list={sections} />
		{/if}
	</Page>
{/if}

{#if selectedId && wide.current}
	<SidePanel bare onClose={() => (selectedId = undefined)}>{@render detail()}</SidePanel>
{/if}
