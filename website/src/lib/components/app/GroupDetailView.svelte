<script lang="ts">
	import { Page, Navbar, NavbarBackLink, SegmentedButton, Preloader } from 'konsta/svelte';
	import Segments from './Segments.svelte';
	import { telegramTrpc } from '$lib/trpc/telegramClient';
	import { createPaginatedList } from '$lib/paginatedList.svelte';
	import CardRows from './CardRows.svelte';
	import InfiniteScrollSentinel from './InfiniteScrollSentinel.svelte';
	import LoadError from './LoadError.svelte';
	import GoalButton from './GoalButton.svelte';
	import type { Group, Kind, ShelfItem } from '$lib/app/shelf.svelte';
	import { fill, t } from '$lib/app/texts';

	type Tab = 'owned' | 'missing';
	type Result = { rows: ShelfItem[]; total: number; ownedCount: number; missingCount: number };
	type TradeFilter = 'all' | 'tradable' | 'nonTradable';

	const PAGE_SIZE = 20;

	let {
		kind = 'cards',
		by = 'genre',
		group,
		viewingUserId,
		readOnly = false,
		refresh = 0,
		onBack,
		onOpenActions,
	}: {
		kind?: Kind;
		// what the group is, on the discoteca
		by?: 'genre' | 'artist';
		group: Pick<Group, 'id' | 'name' | 'isGoal'>;
		viewingUserId?: number;
		readOnly?: boolean;
		// bumped by the parent when a card is discarded from its sheet
		refresh?: number;
		onBack: () => void;
		onOpenActions?: (card: ShelfItem) => void;
	} = $props();

	let tab = $state<Tab>('owned');
	let ownedCount = $state(0);
	let missingCount = $state(0);
	let isGoal = $state(group.isGoal);
	let tradeFilter = $state<TradeFilter>('all');

	if (isGoal === undefined && kind === 'cards') {
		telegramTrpc.telegram.cards.goalStatus.query({ id: group.id }).then((result) => (isGoal = result)).catch(() => {});
	}

	const cards = createPaginatedList<ShelfItem, Result>(
		(offset) => {
			const page = { id: group.id, targetUserId: viewingUserId, ownedFilter: tab, limit: PAGE_SIZE, offset };
			return kind === 'cards' ? telegramTrpc.telegram.cards.groupItems.query(page) : telegramTrpc.telegram.discoteca.groupItems.query({ ...page, by });
		},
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
		tab === 'missing' || tradeFilter === 'all' ? cards.items
			: tradeFilter === 'tradable' ? cards.items.filter(c => c.tradable)
			: cards.items.filter(c => !c.tradable)
	);
</script>

<Page class="pb-safe-24">
	<Navbar title={group.name}>
		{#snippet left()}
			<NavbarBackLink onclick={onBack} />
		{/snippet}
		{#snippet right()}
			{#if isGoal !== undefined}<GoalButton {kind} id={group.id} {isGoal} onChanged={(changed) => (isGoal = changed)} />{/if}
		{/snippet}
	</Navbar>

	<div class="p-4">
		<Segments>
			<SegmentedButton active={tab === 'owned'} onClick={() => (tab = 'owned')}>{fill(t.collections.found, { count: ownedCount })}</SegmentedButton>
			<SegmentedButton active={tab === 'missing'} onClick={() => (tab = 'missing')}>{fill(t.collections.missing, { count: missingCount })}</SegmentedButton>
		</Segments>
		{#if tab === 'owned'}<div class="mt-3">
			<Segments>
				<SegmentedButton active={tradeFilter === 'all'} onClick={() => (tradeFilter = 'all')}>{t.collections.anyTrade}</SegmentedButton>
				<SegmentedButton active={tradeFilter === 'tradable'} onClick={() => (tradeFilter = 'tradable')}>{t.collections.tradable}</SegmentedButton>
				<SegmentedButton active={tradeFilter === 'nonTradable'} onClick={() => (tradeFilter = 'nonTradable')}>{t.collections.notTradable}</SegmentedButton>
			</Segments>
		</div>{/if}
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
