<script lang="ts">
	import { Page, Navbar, Searchbar, Preloader, Segmented, SegmentedButton, List, ListItem, Toggle } from 'konsta/svelte';
	import { telegramTrpc } from '$lib/trpc/telegramClient';
	import { createPaginatedList } from '$lib/paginatedList.svelte';
	import CollectionCard from './CollectionCard.svelte';
	import SubcategoryDetailView from './SubcategoryDetailView.svelte';
	import InfiniteScrollSentinel from './InfiniteScrollSentinel.svelte';
	import CardActionsSheet from './CardActionsSheet.svelte';
	import LoadError from './LoadError.svelte';
	import { debounced } from '$lib/debounced.svelte';
	import { fill, t } from '$lib/app/texts';

	type Progress = { subcategoryId: number; subcategoryName: string; categoryName: string; imageUrl: string | null; owned: number; total: number; isGoal: boolean };
	type CardRow = { id: number; name: string; imageUrl: string | null; rarityName: string; rarityEmoji: string; ownedCount: number; tradable: boolean };
	type ViewMode = 'default' | 'closest' | 'completed';

	const PAGE_SIZE = 20;

	let searchQuery = $state('');
	const search = debounced(() => searchQuery);
	let viewMode = $state<ViewMode>('default');

	let hideCompletedInSearch = $state(false);
	let sortBy = $derived<'default' | 'closest'>(viewMode === 'closest' ? 'closest' : 'default');
	let completionFilter = $derived<'all' | 'incomplete' | 'completed'>(
		viewMode === 'completed' ? 'completed'
			: viewMode === 'closest' ? 'incomplete'
			: search.current && hideCompletedInSearch ? 'incomplete'
			: 'all',
	);
	const collections = createPaginatedList<Progress, { rows: Progress[]; total: number }>((offset) =>
		telegramTrpc.telegram.cards.overview.query({
			query: search.current || undefined,
			sortBy,
			completionFilter,
			limit: PAGE_SIZE,
			offset,
		}),
		(collection) => collection.subcategoryId,
	);
	let detail = $state<Progress | undefined>(undefined);
	let stats = $state<{ completed: number; total: number } | undefined>(undefined);
	let actionsCard = $state<CardRow | undefined>(undefined);
	let discards = $state(0);
	let myName = $state<string | undefined>(undefined);
	telegramTrpc.telegram.cards.myDisplayName.query().then((name) => (myName = name)).catch(() => {});

	$effect(() => {
		search.current;
		sortBy;
		completionFilter;
		collections.reset();
	});

	telegramTrpc.telegram.cards.collectionStats.query().then((result) => (stats = result)).catch(() => {});

	function onBack() {
		detail = undefined;
		collections.reset();
	}

	function setGoal(subcategoryId: number, isGoal: boolean) {
		collections.items = collections.items.map((c) => (c.subcategoryId === subcategoryId ? { ...c, isGoal } : c));
	}
</script>

{#if detail}
	<SubcategoryDetailView
		subcategoryId={detail.subcategoryId}
		subcategoryName={detail.subcategoryName}
		initialIsGoal={detail.isGoal}
		refresh={discards}
		{onBack}
		onOpenActions={(c) => (actionsCard = c)}
	/>
{:else}
	<Page class="pb-safe-24">
		<Navbar title={myName ? fill(t.collections.titleOf, { name: myName }) : t.collections.title}>
			{#snippet subnavbar()}
				<Searchbar value={searchQuery} onInput={(e: Event) => (searchQuery = (e.target as HTMLInputElement).value)} onClear={() => (searchQuery = '')} placeholder={t.common.search} />
			{/snippet}
		</Navbar>

		{#if searchQuery}
			<List strong outline class="m-4">
				<ListItem title={t.collections.hideCompleted}>
					{#snippet after()}
						<Toggle checked={hideCompletedInSearch} onChange={(e: Event) => (hideCompletedInSearch = (e.target as HTMLInputElement).checked)} />
					{/snippet}
				</ListItem>
			</List>
		{/if}
		<div class={searchQuery ? 'p-4 pt-0' : 'p-4'}>
			<Segmented strong>
				<SegmentedButton class="px-0.5! text-[13px]! whitespace-nowrap" active={viewMode === 'default'} onClick={() => (viewMode = 'default')}>{t.collections.all}{stats ? ` (${stats.total})` : ''}</SegmentedButton>
				<SegmentedButton class="px-0.5! text-[13px]! whitespace-nowrap" active={viewMode === 'closest'} onClick={() => (viewMode = 'closest')}>{t.collections.closest}</SegmentedButton>
				<SegmentedButton class="px-0.5! text-[13px]! whitespace-nowrap" active={viewMode === 'completed'} onClick={() => (viewMode = 'completed')}>{t.collections.completed}{stats ? ` (${stats.completed})` : ''}</SegmentedButton>
			</Segmented>
		</div>

		{#if collections.resetLoading}
			<div class="flex justify-center p-8"><Preloader /></div>
		{:else if collections.error && collections.items.length === 0}
			<LoadError onRetry={collections.reset} />
		{:else}
			<div class="grid grid-cols-1 gap-4 p-4 lg:grid-cols-2">
				{#each collections.items as collection (collection.subcategoryId)}
					<CollectionCard {collection} onOpen={(c) => (detail = c)} onGoalChanged={(isGoal) => setGoal(collection.subcategoryId, isGoal)} />
				{/each}
			</div>
			<InfiniteScrollSentinel list={collections} />
		{/if}
	</Page>
{/if}

<CardActionsSheet card={actionsCard} onClose={() => (actionsCard = undefined)} onDiscarded={() => discards++} />
