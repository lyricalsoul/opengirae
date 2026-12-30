<script lang="ts">
	import { telegramTrpc } from '#lib/trpc/telegramClient.ts';
	import { createPaginatedList } from '#lib/paginatedList.svelte.ts';
	import AuctionRows from './AuctionRows.svelte';
	import { createClock } from '#lib/clock.svelte.ts';
	import type { AuctionListItem } from '#lib/auction.ts';
	import AuctionListPage from './AuctionListPage.svelte';
	import { t } from '#lib/app/texts.ts';

	let {
		categoryId,
		categoryName,
		onBack,
		onOpenAuction,
	}: {
		categoryId: number;
		categoryName: string;
		onBack: () => void;
		onOpenAuction: (auctionId: number) => void;
	} = $props();

	const PAGE_SIZE = 20;
	const clock = createClock();

	const auctions = createPaginatedList<AuctionListItem, { rows: AuctionListItem[]; total: number }>((offset) =>
		telegramTrpc.telegram.auctions.list.query({ categoryId, sortBy: 'urgency', limit: PAGE_SIZE, offset }),
		(row) => row.auction.id,
	);
	auctions.reset();
</script>

<AuctionListPage title={categoryName} empty={t.auctions.empty} {auctions} {onBack}>
	<AuctionRows auctions={auctions.items} now={clock.now} onOpen={onOpenAuction} />
</AuctionListPage>
