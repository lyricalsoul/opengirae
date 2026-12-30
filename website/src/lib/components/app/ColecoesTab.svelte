<script lang="ts">
	import { untrack } from 'svelte';
	import { Page, Navbar, Searchbar, Preloader, SegmentedButton, List, ListItem, Toggle } from 'konsta/svelte';
	import Segments from './Segments.svelte';
	import { telegramTrpc } from '#lib/trpc/telegramClient.ts';
	import { createPaginatedList } from '#lib/paginatedList.svelte.ts';
	import CategoryFilter from './CategoryFilter.svelte';
	import CollectionCard from './CollectionCard.svelte';
	import GroupDetailView from './GroupDetailView.svelte';
	import KindSwitch from './KindSwitch.svelte';
	import InfiniteScrollSentinel from './InfiniteScrollSentinel.svelte';
	import CardActionsSheet from './CardActionsSheet.svelte';
	import LoadError from './LoadError.svelte';
	import { debounced } from '#lib/debounced.svelte.ts';
	import { shelf, type Group, type Kind, type ShelfItem } from '#lib/app/shelf.svelte.ts';
	import { fill, t } from '#lib/app/texts.ts';
	import { topbar } from '#lib/app/wide.svelte.ts';

	type ViewMode = 'default' | 'closest' | 'completed' | 'genre' | 'artist';

	// remounted when the kind changes
	let { kind }: { kind: Kind } = $props();

	const PAGE_SIZE = 20;

	let searchQuery = $state('');
	const search = debounced(() => searchQuery);
	let viewMode = $state<ViewMode>(untrack(() => (kind === 'cards' ? 'default' : 'genre')));

	let categories = $state<{ id: number; name: string; emoji: string }[]>([]);
	let category = $state<number>();

	let hideCompletedInSearch = $state(false);
	let sortBy = $derived<'default' | 'closest'>(viewMode === 'closest' ? 'closest' : 'default');
	let completionFilter = $derived<'all' | 'incomplete' | 'completed'>(
		viewMode === 'completed' ? 'completed'
			: viewMode === 'closest' ? 'incomplete'
			: search.current && hideCompletedInSearch ? 'incomplete'
			: 'all',
	);
	const collections = createPaginatedList<Group, { rows: Group[]; total: number }>(
		async (offset) => {
			const page = { query: search.current || undefined, limit: PAGE_SIZE, offset };
			if (viewMode === 'genre') return telegramTrpc.telegram.discoteca.genres.query(page);
			if (viewMode === 'artist') return telegramTrpc.telegram.discoteca.artists.query(page);
			const { rows, total } = await telegramTrpc.telegram.cards.overview.query({ ...page, categoryId: category, sortBy, completionFilter });
			return { total, rows: rows.map(({ subcategoryId, subcategoryName, categoryName, ...row }) => ({ ...row, id: subcategoryId, name: subcategoryName, subtitle: categoryName })) };
		},
		(collection) => collection.id,
	);
	let detail = $state<Group | undefined>(undefined);
	let stats = $state<{ completed: number; total: number } | undefined>(undefined);
	let actionsCard = $state<ShelfItem | undefined>(undefined);
	let discards = $state(0);
	let myName = $state<string | undefined>(undefined);
	telegramTrpc.telegram.cards.myDisplayName.query().then((name) => (myName = name)).catch(() => {});

	$effect(() => {
		search.current;
		viewMode;
		sortBy;
		completionFilter;
		category;
		collections.reset();
	});

	if (untrack(() => kind) === 'cards') {
		telegramTrpc.telegram.cards.categories.query({ of: 'all' }).then((result) => (categories = result)).catch(() => {});
		$effect(() => {
			let stale = false;
			telegramTrpc.telegram.cards.collectionStats.query({ categoryId: category }).then((result) => { if (!stale) stats = result; }).catch(() => {});
			return () => (stale = true);
		});
	}

	function onBack() {
		detail = undefined;
		actionsCard = undefined;
		collections.reset();
	}

	function setGoal(id: number, isGoal: boolean) {
		collections.items = collections.items.map((c) => (c.id === id ? { ...c, isGoal } : c));
	}
</script>

{#snippet kindSwitch()}<KindSwitch />{/snippet}

{#snippet mode(value: ViewMode, label: string, count?: number)}
	<SegmentedButton class="px-0.5! text-[13px]! whitespace-nowrap" active={viewMode === value} onClick={() => (viewMode = value)}>{label}{count === undefined ? '' : ` (${count})`}</SegmentedButton>
{/snippet}

{#if detail}
	<GroupDetailView
		{kind}
		by={viewMode === 'artist' ? 'artist' : 'genre'}
		group={detail}
		refresh={discards}
		openId={actionsCard?.id}
		{onBack}
		onOpenActions={(c) => (actionsCard = c)}
	/>
{:else}
	<Page class="pb-safe-24">
		<Navbar {...topbar} title={shelf.hasDiscoteca ? kindSwitch : myName ? fill(t.collections.titleOf, { name: myName }) : t.collections.title} centerTitle={!shelf.hasDiscoteca} titleClass="{shelf.hasDiscoteca ? 'mx-0!' : ''} {topbar.titleClass}">
			{#snippet subnavbar()}
				<Searchbar value={searchQuery} onInput={(e: Event) => (searchQuery = (e.target as HTMLInputElement).value)} onClear={() => (searchQuery = '')} placeholder={t.common.search} />
			{/snippet}
		</Navbar>

		{#if searchQuery && kind === 'cards'}
			<List strong outline class="m-4 lg:max-w-96">
				<ListItem title={t.collections.hideCompleted}>
					{#snippet after()}
						<Toggle checked={hideCompletedInSearch} onChange={(e: Event) => (hideCompletedInSearch = (e.target as HTMLInputElement).checked)} />
					{/snippet}
				</ListItem>
			</List>
		{/if}
		<div class="lg:flex lg:items-start">
		<div class="{searchQuery && kind === 'cards' ? 'p-4 pt-0' : 'p-4'} lg:w-md lg:shrink-0">
			<Segments>
				{#if kind === 'cards'}
					{@render mode('default', t.collections.all, stats?.total)}
					{@render mode('closest', t.collections.closest)}
					{@render mode('completed', t.collections.completed, stats?.completed)}
				{:else}
					{@render mode('genre', t.discoteca.genres)}
					{@render mode('artist', t.discoteca.artists)}
				{/if}
			</Segments>
		</div>
		<CategoryFilter {categories} bind:value={category} />
		</div>

		{#if collections.resetLoading}
			<div class="flex justify-center p-8"><Preloader /></div>
		{:else if collections.error && collections.items.length === 0}
			<LoadError onRetry={collections.reset} />
		{:else}
			<div class="grid grid-cols-1 gap-4 p-4 lg:grid-cols-[repeat(auto-fill,minmax(16rem,1fr))]">
				{#each collections.items as collection (collection.id)}
					<CollectionCard {kind} {collection} onOpen={(c) => (detail = c)} onGoalChanged={(isGoal) => setGoal(collection.id, isGoal)} />
				{/each}
			</div>
			<InfiniteScrollSentinel list={collections} />
		{/if}
	</Page>
{/if}

<CardActionsSheet card={actionsCard} onClose={() => (actionsCard = undefined)} onDiscarded={() => discards++} />
