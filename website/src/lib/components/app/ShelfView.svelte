<script lang="ts">
	import { untrack } from 'svelte';
	import { Page, Navbar, Searchbar, Link, Preloader, BlockTitle, SegmentedButton } from 'konsta/svelte';
	import Segments from './Segments.svelte';
	import { telegramTrpc } from '#lib/trpc/telegramClient.ts';
	import { createPaginatedList } from '#lib/paginatedList.svelte.ts';
	import CategoryFilter from './CategoryFilter.svelte';
	import CardRows from './CardRows.svelte';
	import CardActionsSheet from './CardActionsSheet.svelte';
	import WishlistGrid from './WishlistGrid.svelte';
	import WishlistActionsSheet from './WishlistActionsSheet.svelte';
	import BulkDiscardBar from './BulkDiscardBar.svelte';
	import GroupDetailView from './GroupDetailView.svelte';
	import KindSwitch from './KindSwitch.svelte';
	import InfiniteScrollSentinel from './InfiniteScrollSentinel.svelte';
	import LoadError from './LoadError.svelte';
	import FolderList from './folders/FolderList.svelte';
	import FolderForm from './folders/FolderForm.svelte';
	import FolderView from './folders/FolderView.svelte';
	import { debounced } from '#lib/debounced.svelte.ts';
	import { toast } from '#lib/stores/toast.svelte.ts';
	import { shelf, wordsFor, type Kind, type ShelfItem, type WishItem } from '#lib/app/shelf.svelte.ts';
	import { createSelection } from '#lib/app/selection.svelte.ts';
	import { fill, t } from '#lib/app/texts.ts';
	import { topbar } from '#lib/app/wide.svelte.ts';

	type Section = { subcategoryId: number; subcategoryName: string; categoryEmoji: string; categoryName: string; total: number; cards: ShelfItem[] };
	type View = 'cards' | 'album' | 'single' | 'wishlist' | 'folders';
	type Result<T> = { rows: T[]; total: number };

	const PAGE_SIZE = 10;
	const ITEMS_PAGE_SIZE = 25;

	// remounted when the kind changes. viewingUserId is only set for someone else's shelf
	let { kind, viewingUserId, viewingName = '' }: { kind: Kind; viewingUserId?: number; viewingName?: string } = $props();

	const api = $derived(telegramTrpc.telegram[kind]);
	const words = $derived(wordsFor(kind));
	const readOnly = $derived(viewingUserId !== undefined);

	const views = $derived<{ view: View; label: string }[]>([
		...(kind === 'cards' ? [{ view: 'cards' as const, label: t.cards.title }] : [{ view: 'album' as const, label: t.discoteca.albums }, { view: 'single' as const, label: t.discoteca.singles }]),
		{ view: 'wishlist', label: t.discoteca.wishes },
		{ view: 'folders', label: t.folders.title },
	]);
	// stays on the pastas when the kind changes, or when a link from the bot asked for them
	let view = $state<View>(untrack(() => (shelf.onFolders ? 'folders' : views[0]!.view)));
	const ofItems = $derived(view !== 'wishlist' && view !== 'folders');
	let openFolder = $state<number>();
	let creating = $state(false);

	// back to the list it is in, which isn't this one when it was made with the other type
	function closeFolder(of?: Kind) {
		openFolder = undefined;
		if (of) shelf.kind = of;
	}
	let type = $state<'album' | 'single'>('album');

	let searchQuery = $state('');
	const search = debounced(() => searchQuery);
	let categories = $state<{ id: number; name: string; emoji: string }[]>([]);
	// one choice for the cards and one for the wishlist, so going back and forth keeps both
	let ownedCategory = $state<number>();
	let wishCategory = $state<number>();
	let ownedWishes = $state(false);
	const sections = createPaginatedList<Section, Result<Section>>((offset) =>
		telegramTrpc.telegram.cards.bySubcategory.query({ query: search.current || undefined, categoryId: ownedCategory, limit: PAGE_SIZE, offset, targetUserId: viewingUserId }),
		(section) => section.subcategoryId,
	);
	const entries = createPaginatedList<ShelfItem, Result<ShelfItem>>((offset) =>
		telegramTrpc.telegram.discoteca.owned.query({ type, query: search.current || undefined, limit: ITEMS_PAGE_SIZE, offset, targetUserId: viewingUserId }),
		(entry) => entry.id,
	);
	const owned = $derived(kind === 'cards' ? sections : entries);
	const wishlist = createPaginatedList<WishItem, Result<WishItem>>((offset) =>
		kind === 'cards'
			? telegramTrpc.telegram.cards.wishlist.query({ categoryId: wishCategory, owned: ownedWishes || undefined, limit: ITEMS_PAGE_SIZE, offset, targetUserId: viewingUserId })
			: telegramTrpc.telegram.discoteca.wishlist.query({ owned: ownedWishes || undefined, limit: ITEMS_PAGE_SIZE, offset, targetUserId: viewingUserId }),
		(card) => card.id,
	);

	let wishlistQuery = $state('');
	const wishlistSearch = debounced(() => wishlistQuery.trim());
	const catalogSearch = createPaginatedList<WishItem, Result<WishItem>>((offset) =>
		kind === 'cards'
			? telegramTrpc.telegram.cards.search.query({ query: wishlistSearch.current, categoryId: wishCategory, limit: ITEMS_PAGE_SIZE, offset })
			: telegramTrpc.telegram.discoteca.search.query({ query: wishlistSearch.current, limit: ITEMS_PAGE_SIZE, offset }),
		(card) => card.id,
	);
	let browsingWishlist = $derived(!wishlistSearch.current);

	const selection = createSelection();
	let actionsCard = $state<ShelfItem | undefined>(undefined);
	let wishlistActionsCard = $state<WishItem | undefined>(undefined);
	let discards = $state(0);
	const ownerTitle = $derived(readOnly ? fill(words.titleOf, { name: viewingName }) : t.cards.title);
	let detailSection = $state<{ subcategoryId: number; subcategoryName: string } | undefined>(undefined);

	$effect(() => {
		search.current;
		type;
		ownedCategory;
		owned.reset();
	});

	$effect(() => {
		wishCategory;
		ownedWishes;
		if (view === 'wishlist') untrack(wishlist.reset);
	});

	const categoriesOf = $derived(ofItems ? 'owned' : browsingWishlist ? 'wishlist' : 'all');
	let wishesChanged = $state(0);
	$effect(() => {
		if (kind !== 'cards') return;
		wishesChanged;
		const of = categoriesOf;
		let stale = false;
		telegramTrpc.telegram.cards.categories.query({ of, targetUserId: viewingUserId }).then((result) => {
			if (stale) return;
			categories = result;
			const gone = (id?: number) => id !== undefined && !result.some((c) => c.id === id);
			if (of === 'owned' && gone(ownedCategory)) ownedCategory = undefined;
			if (of !== 'owned' && gone(wishCategory)) wishCategory = undefined;
		}).catch(() => {});
		return () => (stale = true);
	});

	$effect(() => {
		if (!readOnly && !browsingWishlist) catalogSearch.reset();
	});

	function onWishlistReorder(ids: number[]) {
		api.wishlistReorder.mutate({ ids }).catch(() => {
			toast.error(t.cards.orderFailed);
			wishlist.reset();
		});
	}

	function onWishlistCardChanged(card: WishItem, onWishlist: boolean, saved: Promise<unknown>) {
		const filtered = wishCategory !== undefined || ownedWishes;
		saved.then(() => {
			wishesChanged++;
			// it may not belong to the part that is showing
			if (filtered) wishlist.reset();
		}, () => {});
		if (filtered) return;
		if (onWishlist) {
			if (!wishlist.items.some((c) => c.id === card.id)) {
				// new ones go last, so with pages left to load it will come with them
				if (!wishlist.hasMore) wishlist.items = [...wishlist.items, card];
				wishlist.total += 1;
			}
		} else {
			if (wishlist.items.some((c) => c.id === card.id)) {
				wishlist.items = wishlist.items.filter((c) => c.id !== card.id);
				wishlist.total -= 1;
			}
		}
	}

	let visibleCards = $derived(kind === 'cards' ? sections.items.flatMap((s) => s.cards) : entries.items);
	let selectedCards = $derived(visibleCards.filter((c) => selection.ids.has(c.id)));

	function show(next: View) {
		if (next === view) return;
		view = next;
		actionsCard = wishlistActionsCard = undefined;
		shelf.onFolders = next === 'folders';
		// what was picked in one list can't be sold from another
		if (kind === 'discoteca') selection.set(false);
		if (next === 'album' || next === 'single') type = next;
	}

	function onBulkDone() {
		selection.set(false);
		owned.reset();
	}

	function onSingleDiscarded(id: number, remainingCount: number) {
		discards++;
		const without = (items: ShelfItem[]) =>
			remainingCount > 0 ? items.map((c) => (c.id === id ? { ...c, ownedCount: remainingCount } : c)) : items.filter((c) => c.id !== id);
		sections.items = sections.items.map((s) => ({ ...s, cards: without(s.cards) }));
		entries.items = without(entries.items);
	}

	// what was picked out here isn't on the other screen
	function openSection(section: Section) {
		selection.set(false);
		detailSection = section;
	}

	function onBack() {
		detailSection = undefined;
		sections.reset();
	}
</script>

{#snippet rows(cards: ShelfItem[])}
	<CardRows
		{cards}
		selectionMode={selection.on}
		selectedIds={selection.ids}
		quantities={selection.quantities}
		{readOnly}
		openId={actionsCard?.id}
		onToggleSelect={selection.toggle}
		onQuantityChange={selection.setQuantity}
		onOpenActions={(c) => (actionsCard = c)}
	/>
{/snippet}

{#snippet kindSwitch()}<KindSwitch />{/snippet}

{#snippet searchbars()}
	{#if ofItems}
		<Searchbar value={searchQuery} onInput={(e: Event) => (searchQuery = (e.target as HTMLInputElement).value)} onClear={() => (searchQuery = '')} placeholder={t.common.search} />
	{:else if view === 'wishlist' && !readOnly}
		<Searchbar value={wishlistQuery} onInput={(e: Event) => (wishlistQuery = (e.target as HTMLInputElement).value)} onClear={() => (wishlistQuery = '')} placeholder={words.searchAny} />
	{/if}
{/snippet}

{#if openFolder !== undefined}
	<FolderView id={openFolder} onBack={closeFolder} />
{:else if detailSection}
	<GroupDetailView
		group={{ id: detailSection.subcategoryId, name: detailSection.subcategoryName }}
		{viewingUserId}
		{readOnly}
		openId={actionsCard?.id}
		refresh={discards}
		{onBack}
		onOpenActions={(c) => (actionsCard = c)}
	/>
{:else}
	<Page class="pb-safe-24">
		<Navbar {...topbar} title={shelf.hasDiscoteca ? kindSwitch : ownerTitle} subnavbar={view === 'folders' ? undefined : searchbars} centerTitle={!shelf.hasDiscoteca} titleClass="{shelf.hasDiscoteca ? 'mx-0!' : ''} {topbar.titleClass}">
			{#snippet right()}
				{#if view === 'folders' && !readOnly}
					<Link onClick={() => (creating = true)}>{t.folders.create}</Link>
				{:else if ofItems && !readOnly}
					<Link onClick={() => selection.set(!selection.on)}>{selection.on ? t.common.cancel : t.cards.select}</Link>
				{/if}
			{/snippet}
		</Navbar>

		{#if readOnly && shelf.hasDiscoteca}<BlockTitle>{ownerTitle}</BlockTitle>{/if}
		<div class="lg:flex lg:items-start">
		<div class="p-4 pb-0 lg:w-96 lg:shrink-0">
			<Segments>
				{#each views as option (option.view)}
					<SegmentedButton active={view === option.view} onClick={() => show(option.view)}>{option.label}</SegmentedButton>
				{/each}
			</Segments>
		</div>
		{#if kind === 'cards'}
			{#if view === 'wishlist'}<CategoryFilter {categories} bind:value={wishCategory} />{:else if ofItems}<CategoryFilter {categories} bind:value={ownedCategory} />{/if}
		{/if}
		</div>

		{#if view === 'folders'}
			<FolderList {kind} {viewingUserId} onOpen={(id) => (openFolder = id)} />
		{:else if view !== 'wishlist'}
			{#if owned.resetLoading}
				<div class="flex justify-center p-8"><Preloader /></div>
			{:else if owned.error && owned.items.length === 0}
				<LoadError onRetry={owned.reset} />
			{:else if kind === 'cards'}
				{#each sections.items as section (section.subcategoryId)}
					<BlockTitle>
						<span>{section.categoryEmoji} {section.subcategoryName}</span>
						{#if section.total > section.cards.length}
							<Link onClick={() => openSection(section)}>{t.common.seeMore}</Link>
						{/if}
					</BlockTitle>
					{@render rows(section.cards)}
				{/each}
			{:else if entries.items.length === 0}
				<div class="p-8 text-center text-black/55 dark:text-white/55">
					{search.current ? t.common.nothingFound : type === 'album' ? t.discoteca.noAlbums : t.discoteca.noSingles}
				</div>
			{:else}
				{@render rows(entries.items)}
			{/if}
			<InfiniteScrollSentinel list={owned} />
		{:else if browsingWishlist}
			{#if !readOnly}
				<div class="p-4 pb-0 lg:max-w-96">
					<Segments>
						<SegmentedButton active={!ownedWishes} onClick={() => (ownedWishes = false)}>{t.cards.allWishes}</SegmentedButton>
						<SegmentedButton active={ownedWishes} onClick={() => (ownedWishes = true)}>{t.cards.ownedWishes}</SegmentedButton>
					</Segments>
				</div>
			{/if}
			{#if wishlist.resetLoading}
				<div class="flex justify-center p-8"><Preloader /></div>
			{:else if wishlist.error && wishlist.items.length === 0}
				<LoadError onRetry={wishlist.reset} />
			{:else if wishlist.items.length === 0}
				<div class="p-8 text-center text-black/55 dark:text-white/55">{ownedWishes ? t.cards.noOwnedWishes : words.wishlistEmpty}</div>
			{:else}
				<!-- the order that gets saved is of the whole list, so part of it can't be dragged -->
				<WishlistGrid bind:items={wishlist.items} reorderable={!readOnly && wishCategory === undefined && !ownedWishes} onOpen={(c) => (wishlistActionsCard = c)} onReorder={onWishlistReorder} />
				<InfiniteScrollSentinel list={wishlist} />
			{/if}
		{:else if catalogSearch.resetLoading}
			<div class="flex justify-center p-8"><Preloader /></div>
		{:else if catalogSearch.error && catalogSearch.items.length === 0}
			<LoadError onRetry={catalogSearch.reset} />
		{:else}
			<WishlistGrid bind:items={catalogSearch.items} reorderable={false} onOpen={(c) => (wishlistActionsCard = c)} onReorder={() => {}} />
			<InfiniteScrollSentinel list={catalogSearch} />
		{/if}
	</Page>
{/if}

{#if !readOnly}
	<FolderForm opened={creating} onClose={() => (creating = false)} onSaved={(id) => { creating = false; openFolder = id; }} />
{/if}
<CardActionsSheet card={actionsCard} {readOnly} onClose={() => (actionsCard = undefined)} onDiscarded={onSingleDiscarded} />
{#if !readOnly}
	<WishlistActionsSheet card={wishlistActionsCard} onClose={() => (wishlistActionsCard = undefined)} onChanged={onWishlistCardChanged} onFailed={wishlist.reset} />
{/if}

{#if !readOnly && selection.on && selectedCards.length > 0}
	<BulkDiscardBar selectedCards={selectedCards} quantities={selection.quantities} onDone={onBulkDone} />
{/if}
