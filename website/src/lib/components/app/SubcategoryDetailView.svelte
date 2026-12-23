<script lang="ts">
	import { Page, Navbar, NavbarBackLink, Segmented, SegmentedButton, Preloader } from 'konsta/svelte';
	import { telegramTrpc } from '$lib/trpc/telegramClient';
	import { createPaginatedList } from '$lib/paginatedList.svelte';
	import CardRows from './CardRows.svelte';
	import InfiniteScrollSentinel from './InfiniteScrollSentinel.svelte';
	import LoadError from './LoadError.svelte';
	import { toast } from '$lib/stores/toast.svelte';
	import { fill, t } from '$lib/app/texts';

	type Row = { id: number; name: string; imageUrl: string | null; rarityName: string; rarityEmoji: string; ownedCount: number; tradable: boolean; inAuction?: boolean };
	type Tab = 'owned' | 'missing';
	type Result = { rows: Row[]; total: number; ownedCount: number; missingCount: number };
	type TradeFilter = 'all' | 'tradable' | 'nonTradable';

	const PAGE_SIZE = 20;

	let {
		subcategoryId,
		subcategoryName,
		initialIsGoal,
		viewingUserId,
		readOnly = false,
		refresh = 0,
		onBack,
		onOpenActions,
	}: {
		subcategoryId: number;
		subcategoryName: string;
		initialIsGoal?: boolean;
		viewingUserId?: number;
		readOnly?: boolean;
		// bumped by the parent when a card is discarded from its sheet
		refresh?: number;
		onBack: () => void;
		onOpenActions?: (card: Row) => void;
	} = $props();

	let tab = $state<Tab>('owned');
	let ownedCount = $state(0);
	let missingCount = $state(0);
	let isGoal = $state(initialIsGoal ?? false);
	let tradeFilter = $state<TradeFilter>('all');

	if (initialIsGoal === undefined) {
		telegramTrpc.telegram.cards.goalStatus.query({ subcategoryId }).then((result) => (isGoal = result)).catch(() => {});
	}

	const cards = createPaginatedList<Row, Result>(
		(offset) => telegramTrpc.telegram.cards.subcategoryCards.query({ subcategoryId, targetUserId: viewingUserId, ownedFilter: tab, limit: PAGE_SIZE, offset }),
		(card) => card.id,
		(result) => {
			ownedCount = result.ownedCount;
			missingCount = result.missingCount;
		},
	);

	$effect(() => {
		tab;
		refresh;
		cards.reset();
	});

	const filteredItems = $derived(
		tradeFilter === 'all' ? cards.items
			: tradeFilter === 'tradable' ? cards.items.filter(c => c.tradable)
			: cards.items.filter(c => !c.tradable)
	);

	async function toggleGoal() {
		const { goalAdd, goalRemove } = telegramTrpc.telegram.cards;
		try {
			await (isGoal ? goalRemove : goalAdd).mutate({ subcategoryId });
			isGoal = !isGoal;
		} catch {
			toast.error(t.collections.goalFailed);
		}
	}
</script>

<Page class="pb-safe-24">
	<Navbar title={subcategoryName}>
		{#snippet left()}
			<NavbarBackLink onclick={onBack} />
		{/snippet}
		{#snippet right()}
			<button onclick={toggleGoal} aria-label={isGoal ? t.collections.removeGoal : t.collections.addGoal} class="px-2 text-xl">{isGoal ? '⭐' : '☆'}</button>
		{/snippet}
	</Navbar>

	<div class="p-4">
		<Segmented strong>
			<SegmentedButton active={tab === 'owned'} onClick={() => (tab = 'owned')}>{fill(t.collections.found, { count: ownedCount })}</SegmentedButton>
			<SegmentedButton active={tab === 'missing'} onClick={() => (tab = 'missing')}>{fill(t.collections.missing, { count: missingCount })}</SegmentedButton>
		</Segmented>
		<div class="mt-3">
			<Segmented strong>
				<SegmentedButton active={tradeFilter === 'all'} onClick={() => (tradeFilter = 'all')}>{t.collections.anyTrade}</SegmentedButton>
				<SegmentedButton active={tradeFilter === 'tradable'} onClick={() => (tradeFilter = 'tradable')}>{t.collections.tradable}</SegmentedButton>
				<SegmentedButton active={tradeFilter === 'nonTradable'} onClick={() => (tradeFilter = 'nonTradable')}>{t.collections.notTradable}</SegmentedButton>
			</Segmented>
		</div>
	</div>

	{#if cards.resetLoading}
		<div class="flex justify-center p-8"><Preloader /></div>
	{:else if cards.error && cards.items.length === 0}
		<LoadError onRetry={cards.reset} />
	{:else}
		<CardRows cards={filteredItems} {readOnly} {onOpenActions} />
		<InfiniteScrollSentinel list={cards} />
	{/if}
</Page>
