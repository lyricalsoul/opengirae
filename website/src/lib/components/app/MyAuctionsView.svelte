<script lang="ts">
	import { List } from 'konsta/svelte';
	import { telegramTrpc } from '#lib/trpc/telegramClient.ts';
	import { createPaginatedList } from '#lib/paginatedList.svelte.ts';
	import { statusLabel, type AuctionListItem } from '#lib/auction.ts';
	import AuctionListRow from './AuctionListRow.svelte';
	import AuctionStatusChip from './AuctionStatusChip.svelte';
	import AuctionListPage from './AuctionListPage.svelte';
	import { t } from '#lib/app/texts.ts';

	const STATUS_TONE = { active: 'neutral', sold: 'good', expired: 'muted', cancelled: 'bad' } as const;

	let { onBack, onOpenAuction }: { onBack: () => void; onOpenAuction: (auctionId: number) => void } = $props();

	const PAGE_SIZE = 20;

	const auctions = createPaginatedList<AuctionListItem, { rows: AuctionListItem[]; total: number }>((offset) =>
		telegramTrpc.telegram.auctions.mine.query({ limit: PAGE_SIZE, offset }),
		(row) => row.auction.id,
	);
	auctions.reset();
</script>

<AuctionListPage title={t.auctions.mine} empty={t.auctions.noneMine} {auctions} {onBack}>
	<List strong outline class="[&_ul]:lg:grid [&_ul]:lg:grid-cols-[repeat(auto-fill,minmax(18rem,1fr))]">
		{#each auctions.items as row (row.auction.id)}
			{@const status = row.auction.status ?? 'active'}
			<AuctionListRow
				imageUrl={row.cardImageUrl}
				title={`${row.rarityEmoji} ${row.cardName}`}
				price={row.auction.currentBid ?? row.auction.startingBid}
				onclick={() => onOpenAuction(row.auction.id)}
			>
				{#snippet subtitle()}
					<AuctionStatusChip label={statusLabel(status)} tone={STATUS_TONE[status as keyof typeof STATUS_TONE] ?? 'neutral'} />
				{/snippet}
			</AuctionListRow>
		{/each}
	</List>
</AuctionListPage>
