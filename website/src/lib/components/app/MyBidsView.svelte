<script lang="ts">
	import { List } from 'konsta/svelte';
	import { telegramTrpc } from '#lib/trpc/telegramClient.ts';
	import { createPaginatedList } from '#lib/paginatedList.svelte.ts';
	import { statusLabel, type AuctionListItem } from '#lib/auction.ts';
	import AuctionListRow from './AuctionListRow.svelte';
	import AuctionStatusChip from './AuctionStatusChip.svelte';
	import AuctionListPage from './AuctionListPage.svelte';
	import { t } from '#lib/app/texts.ts';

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

<AuctionListPage title={t.auctions.bids} empty={t.auctions.noBids} {auctions} {onBack}>
	<List strong outline class="[&_ul]:lg:grid [&_ul]:lg:grid-cols-[repeat(auto-fill,minmax(18rem,1fr))]">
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
</AuctionListPage>
