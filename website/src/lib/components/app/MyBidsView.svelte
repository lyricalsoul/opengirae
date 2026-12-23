<script lang="ts">
	import { Page, Navbar, NavbarBackLink, Preloader, List } from 'konsta/svelte';
	import { telegramTrpc } from '$lib/trpc/telegramClient';
	import { createPaginatedList } from '$lib/paginatedList.svelte';
	import { statusLabel, type AuctionListItem } from '$lib/auction';
	import AuctionListRow from './AuctionListRow.svelte';
	import AuctionStatusChip from './AuctionStatusChip.svelte';
	import InfiniteScrollSentinel from './InfiniteScrollSentinel.svelte';
	import AuctionBalanceBadge from './AuctionBalanceBadge.svelte';
	import LoadError from './LoadError.svelte';
	import { t } from '$lib/app/texts';

	type BidRow = AuctionListItem & { isLeading: boolean };

	const STATUS_TONE = { sold: 'good', expired: 'muted', cancelled: 'bad' } as const;

	let { onBack, onOpenAuction }: { onBack: () => void; onOpenAuction: (auctionId: number) => void } = $props();

	const PAGE_SIZE = 20;

	const auctions = createPaginatedList<BidRow, { rows: BidRow[]; total: number }>((offset) =>
		telegramTrpc.telegram.auctions.bidding.query({ limit: PAGE_SIZE, offset }),
		(row) => row.auction.id,
	);
	auctions.reset();

	function chip(row: BidRow): { label: string; tone: 'gold' | 'bad' | 'good' | 'muted' | 'neutral' } {
		const status = row.auction.status ?? 'active';
		if (status === 'active') return row.isLeading ? { label: t.auctions.leading, tone: 'gold' } : { label: t.auctions.outbid, tone: 'bad' };
		if (status === 'sold' && row.isLeading) return { label: t.auctions.won, tone: 'good' };
		return { label: statusLabel(status), tone: STATUS_TONE[status as keyof typeof STATUS_TONE] ?? 'neutral' };
	}
</script>

<Page class="pb-safe-24">
	<Navbar title={t.auctions.bids}>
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
		<div class="p-8 text-center text-black/55 dark:text-white/55">{t.auctions.noBids}</div>
	{:else}
		<List strong outline>
			{#each auctions.items as row (row.auction.id)}
				{@const c = chip(row)}
				<AuctionListRow
					imageUrl={row.cardImageUrl}
					title={`${row.rarityEmoji} ${row.cardName}`}
					price={row.auction.currentBid ?? row.auction.startingBid}
					onclick={() => onOpenAuction(row.auction.id)}
				>
					{#snippet subtitle()}
						<AuctionStatusChip label={c.label} tone={c.tone} />
					{/snippet}
				</AuctionListRow>
			{/each}
		</List>
		<InfiniteScrollSentinel list={auctions} />
	{/if}
</Page>
