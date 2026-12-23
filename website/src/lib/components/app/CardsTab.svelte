<script lang="ts">
	import { untrack } from 'svelte';
	import { Page, Navbar, Searchbar, Link, Preloader, BlockTitle, Segmented, SegmentedButton } from 'konsta/svelte';
	import { telegramTrpc } from '$lib/trpc/telegramClient';
	import { createPaginatedList } from '$lib/paginatedList.svelte';
	import CardRows from './CardRows.svelte';
	import CardActionsSheet from './CardActionsSheet.svelte';
	import WishlistGrid from './WishlistGrid.svelte';
	import WishlistActionsSheet from './WishlistActionsSheet.svelte';
	import BulkDiscardBar from './BulkDiscardBar.svelte';
	import SubcategoryDetailView from './SubcategoryDetailView.svelte';
	import InfiniteScrollSentinel from './InfiniteScrollSentinel.svelte';
	import LoadError from './LoadError.svelte';
	import { debounced } from '$lib/debounced.svelte';
	import { toast } from '$lib/stores/toast.svelte';
	import { fill, t } from '$lib/app/texts';

	type CardRow = { id: number; name: string; imageUrl: string | null; rarityName: string; rarityEmoji: string; ownedCount: number; tradable: boolean; inAuction?: boolean };
	type Section = { subcategoryId: number; subcategoryName: string; categoryEmoji: string; categoryName: string; total: number; cards: CardRow[] };
	type WishlistCard = { id: number; name: string; imageUrl: string | null; rarityName: string; rarityEmoji: string };

	const PAGE_SIZE = 10;
	const WISHLIST_PAGE_SIZE = 25;

	let { viewingUserId }: { viewingUserId?: number } = $props();

	let targetInfo = $state<{ displayName: string; isSelf: boolean; viewable: boolean } | undefined>(undefined);
	let targetFailed = $state(false);
	async function loadTarget() {
		if (viewingUserId === undefined) return;
		targetFailed = false;
		try {
			targetInfo = await telegramTrpc.telegram.cards.targetInfo.query({ targetUserId: viewingUserId });
		} catch {
			targetFailed = true;
		}
	}
	loadTarget();
	let readOnly = $derived(!!targetInfo && !targetInfo.isSelf);
	let blocked = $derived(!!targetInfo && !targetInfo.viewable);
	const targetUserIdForQuery = () => (targetInfo && !targetInfo.isSelf ? viewingUserId : undefined);

	type ViewMode = 'cards' | 'wishlist';
	let viewMode = $state<ViewMode>('cards');

	let searchQuery = $state('');
	const search = debounced(() => searchQuery);
	const sections = createPaginatedList<Section, { rows: Section[]; total: number }>((offset) =>
		telegramTrpc.telegram.cards.bySubcategory.query({ query: search.current || undefined, limit: PAGE_SIZE, offset, targetUserId: targetUserIdForQuery() }),
		(section) => section.subcategoryId,
	);
	const wishlist = createPaginatedList<WishlistCard, { rows: WishlistCard[]; total: number }>((offset) =>
		telegramTrpc.telegram.cards.wishlist.query({ limit: WISHLIST_PAGE_SIZE, offset, targetUserId: targetUserIdForQuery() }),
		(card) => card.id,
	);

	let wishlistQuery = $state('');
	const wishlistSearch = debounced(() => wishlistQuery.trim());
	const catalogSearch = createPaginatedList<WishlistCard, { rows: WishlistCard[]; total: number }>((offset) =>
		telegramTrpc.telegram.cards.cardSearch.query({ query: wishlistSearch.current, limit: WISHLIST_PAGE_SIZE, offset }),
		(card) => card.id,
	);
	let browsingWishlist = $derived(!wishlistSearch.current);

	let selectionMode = $state(false);
	let selectedIds = $state(new Set<number>());
	let quantities = $state<Record<number, number>>({});
	let actionsCard = $state<CardRow | undefined>(undefined);
	let wishlistActionsCard = $state<WishlistCard | undefined>(undefined);
	let discards = $state(0);
	let detailSection = $state<{ subcategoryId: number; subcategoryName: string } | undefined>(undefined);

	let targetReady = $derived(viewingUserId === undefined || !!targetInfo);

	$effect(() => {
		search.current;
		if (targetReady && !blocked) sections.reset();
	});

	$effect(() => {
		if (targetReady && !blocked && viewMode === 'wishlist') untrack(wishlist.reset);
	});

	$effect(() => {
		if (!readOnly && !browsingWishlist) catalogSearch.reset();
	});

	function onWishlistReorder(cardIds: number[]) {
		if (readOnly) return;
		telegramTrpc.telegram.cards.wishlistReorder.mutate({ cardIds }).catch(() => {
			toast.error(t.cards.orderFailed);
			wishlist.reset();
		});
	}

	function onWishlistCardChanged(card: WishlistCard, onWishlist: boolean) {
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

	let visibleCards = $derived(sections.items.flatMap((s) => s.cards));
	let selectedCards = $derived(visibleCards.filter((c) => selectedIds.has(c.id)));

	function toggleSelect(cardId: number) {
		const next = new Set(selectedIds);
		if (next.has(cardId)) {
			next.delete(cardId);
			const { [cardId]: _removed, ...rest } = quantities;
			quantities = rest;
		} else {
			next.add(cardId);
			quantities = { ...quantities, [cardId]: 1 };
		}
		selectedIds = next;
	}

	function setQuantity(cardId: number, quantity: number) {
		quantities = { ...quantities, [cardId]: quantity };
	}

	function toggleSelectionMode() {
		selectionMode = !selectionMode;
		if (!selectionMode) {
			selectedIds = new Set();
			quantities = {};
		}
	}

	function onBulkDone() {
		selectionMode = false;
		selectedIds = new Set();
		quantities = {};
		sections.reset();
	}

	function onSingleDiscarded(cardId: number, _coinsAwarded: number, remainingCount: number) {
		discards++;
		sections.items = sections.items.map((s) => ({
			...s,
			cards: remainingCount > 0
				? s.cards.map((c) => (c.id === cardId ? { ...c, ownedCount: remainingCount } : c))
				: s.cards.filter((c) => c.id !== cardId),
		}));
	}

	function onBack() {
		detailSection = undefined;
		sections.reset();
	}
</script>

{#if viewingUserId !== undefined && !targetReady}
	<Page class="pb-safe-24">
		<Navbar title={t.cards.title} />
		{#if targetFailed}
			<LoadError onRetry={loadTarget} />
		{:else}
			<div class="flex justify-center p-8"><Preloader /></div>
		{/if}
	</Page>
{:else if blocked}
	<Page class="pb-safe-24">
		<Navbar title={t.cards.title} />
		<div class="flex h-full flex-col items-center justify-center gap-2 p-4 text-center">
			<p>{t.cards.private}</p>
		</div>
	</Page>
{:else if detailSection}
	<SubcategoryDetailView
		subcategoryId={detailSection.subcategoryId}
		subcategoryName={detailSection.subcategoryName}
		viewingUserId={targetUserIdForQuery()}
		{readOnly}
		refresh={discards}
		{onBack}
		onOpenActions={(c) => (actionsCard = c)}
	/>
{:else}
	<Page class="pb-safe-24">
		<Navbar title={readOnly ? fill(t.cards.titleOf, { name: targetInfo?.displayName ?? '' }) : t.cards.title}>
			{#snippet right()}
				{#if viewMode === 'cards' && !readOnly}
					<Link onClick={toggleSelectionMode}>{selectionMode ? t.common.cancel : t.cards.select}</Link>
				{/if}
			{/snippet}
			{#snippet subnavbar()}
				{#if viewMode === 'cards'}
					<Searchbar value={searchQuery} onInput={(e: Event) => (searchQuery = (e.target as HTMLInputElement).value)} onClear={() => (searchQuery = '')} placeholder={t.common.search} />
				{:else if !readOnly}
					<Searchbar value={wishlistQuery} onInput={(e: Event) => (wishlistQuery = (e.target as HTMLInputElement).value)} onClear={() => (wishlistQuery = '')} placeholder={t.cards.searchAny} />
				{/if}
			{/snippet}
		</Navbar>

		<div class="p-4 pb-0">
			<Segmented strong>
				<SegmentedButton active={viewMode === 'cards'} onClick={() => (viewMode = 'cards')}>{t.cards.title}</SegmentedButton>
				<SegmentedButton active={viewMode === 'wishlist'} onClick={() => (viewMode = 'wishlist')}>{t.cards.wishlist}</SegmentedButton>
			</Segmented>
		</div>

		{#if viewMode === 'cards'}
			{#if sections.resetLoading}
				<div class="flex justify-center p-8"><Preloader /></div>
			{:else if sections.error && sections.items.length === 0}
				<LoadError onRetry={sections.reset} />
			{:else}
				{#each sections.items as section (section.subcategoryId)}
					<BlockTitle>
						<span>{section.categoryEmoji} {section.subcategoryName}</span>
						{#if section.total > section.cards.length}
							<Link onClick={() => (detailSection = section)}>{t.common.seeMore}</Link>
						{/if}
					</BlockTitle>
					<CardRows
						cards={section.cards}
						selectionMode={selectionMode && !readOnly}
						{selectedIds}
						{quantities}
						{readOnly}
						onToggleSelect={toggleSelect}
						onQuantityChange={setQuantity}
						onOpenActions={(c) => (actionsCard = c)}
					/>
				{/each}
				<InfiniteScrollSentinel list={sections} />
			{/if}
		{:else if browsingWishlist}
			{#if wishlist.resetLoading}
				<div class="flex justify-center p-8"><Preloader /></div>
			{:else if wishlist.error && wishlist.items.length === 0}
				<LoadError onRetry={wishlist.reset} />
			{:else if wishlist.items.length === 0}
				<div class="p-8 text-center text-black/55 dark:text-white/55">{t.cards.wishlistEmpty}</div>
			{:else}
				<WishlistGrid bind:items={wishlist.items} reorderable={!readOnly} onOpen={(c) => (wishlistActionsCard = c)} onReorder={onWishlistReorder} />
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

<CardActionsSheet card={actionsCard} {readOnly} onClose={() => (actionsCard = undefined)} onDiscarded={onSingleDiscarded} />
{#if !readOnly}
	<WishlistActionsSheet card={wishlistActionsCard} onClose={() => (wishlistActionsCard = undefined)} onChanged={onWishlistCardChanged} onFailed={wishlist.reset} />
{/if}

{#if !readOnly && selectionMode && selectedCards.length > 0}
	<BulkDiscardBar selectedCards={selectedCards} {quantities} onDone={onBulkDone} />
{/if}
