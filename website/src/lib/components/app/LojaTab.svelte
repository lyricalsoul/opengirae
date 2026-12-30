<script lang="ts">
	import { assetUrl } from '#lib/app/assets.ts';
	import { Page, Navbar, Searchbar, SegmentedButton, BlockTitle, Link, Preloader, Card, Block, Button, Dialog, DialogButton } from 'konsta/svelte';
	import Segments from './Segments.svelte';
	import { telegramTrpc } from '#lib/trpc/telegramClient.ts';
	import StoreItemCard from './StoreItemCard.svelte';
	import StoreItemDetailView from './StoreItemDetailView.svelte';
	import StorefrontCardDetailView from './StorefrontCardDetailView.svelte';
	import PrestigeShop, { type Design, type Shop } from './prestige/PrestigeShop.svelte';
	import UpgradeView from './prestige/UpgradeView.svelte';
	import CollectionView from './prestige/CollectionView.svelte';
	import DesignView from './prestige/DesignView.svelte';
	import type { UpgradeId } from '@girae/database/prestigeRules';
	import WantedCard from './WantedCard.svelte';
	import LoadError from './LoadError.svelte';
	import InfiniteScrollSentinel from './InfiniteScrollSentinel.svelte';
	import { createPaginatedList } from '#lib/paginatedList.svelte.ts';
	import { HTML_LANG } from '#lib/i18n.ts';
	import { debounced } from '#lib/debounced.svelte.ts';
	import { shapeOf, type StorefrontItem } from '#lib/app/shelf.svelte.ts';
	import { coins, fill, locale, num, t } from '#lib/app/texts.ts';
	import { topbar, wide } from '#lib/app/wide.svelte.ts';
	import SidePanel from './SidePanel.svelte';

	type Item = { id: number; title: string; description: string; price: number; itemURL: string; type: 'background' | 'sticker' | 'profile' };
	type Section = 'popular' | 'recent' | 'cheapest';

	const PAGE_SIZE = 20;
	const GRID = 'lg:grid lg:grid-cols-[repeat(auto-fill,minmax(15rem,1fr))]';

	let type = $state<Item['type']>('background');
	let mode = $state<'store' | 'cards' | 'prestige'>('store');

	let prestigeOpen = $state(false);
	let shop = $state<Shop>();
	let shopFailed = $state(false);
	let buying = $state<UpgradeId | Design | 'collection'>();
	telegramTrpc.telegram.prestige.enabled.query().then((open) => (prestigeOpen = open)).catch(() => {});

	async function loadShop() {
		shopFailed = false;
		try {
			shop = await telegramTrpc.telegram.prestige.shop.query();
		} catch {
			shopFailed = true;
		}
	}
	async function onBought(next?: 'collection') {
		await loadShop();
		buying = next;
	}

	type GiroTier = { tierIndex: number; exhausted: boolean; giros: number | null; price: number | null; resetsAt: string };
	let giroTier = $state<GiroTier | null>(null);
	let giroLoading = $state(false);
	let giroPurchasing = $state(false);
	let giroError = $state<string | null>(null);
	let giroConfirming = $state(false);

	let storefrontCards = $state<StorefrontItem[]>([]);
	let storefrontEntries = $state<StorefrontItem[]>([]);
	let storefrontResetsAt = $state<string | null>(null);
	let storefrontLoading = $state(false);
	let selectedStorefrontCard = $state<StorefrontItem | undefined>(undefined);

	let searchQuery = $state('');
	const search = debounced(() => searchQuery.trim());
	let ownedIds = $state<number[]>([]);
	let equippedIds = $state<{ background: number | null; sticker: number | null; profile: number | null }>({ background: null, sticker: null, profile: null });
	let balance = $state(0);
	let homeFailed = $state(false);
	let homeLoadedOnce = $state(false);

	let popularItems = $state<Item[]>([]);
	let recentItems = $state<Item[]>([]);
	let cheapestItems = $state<Item[]>([]);

	let expandedSection = $state<Section | null>(null);
	type ItemPage = { rows: Item[]; total: number };
	const expanded = createPaginatedList<Item, ItemPage>(
		(offset) => queryForSection(expandedSection!).query({ type, limit: PAGE_SIZE, offset }) as Promise<ItemPage>,
		(item) => item.id,
	);
	const results = createPaginatedList<Item, ItemPage>(
		(offset) => telegramTrpc.telegram.store.search.query({ type, query: search.current, limit: PAGE_SIZE, offset }) as Promise<ItemPage>,
		(item) => item.id,
	);

	let selectedItem = $state<Item | undefined>(undefined);

	async function loadHome() {
		const requested = type;
		homeFailed = false;
		// a row that scrolls on a phone, a grid on a computer
		const perRow = wide.current ? 12 : 5;
		try {
			const [popular, recent, cheapest, owned, equipped, myBalance] = await Promise.all([
				telegramTrpc.telegram.store.popular.query({ type, limit: perRow }),
				telegramTrpc.telegram.store.recent.query({ type, limit: perRow }),
				telegramTrpc.telegram.store.cheapest.query({ type, limit: perRow }),
				telegramTrpc.telegram.store.ownedItemIds.query(),
				telegramTrpc.telegram.store.equippedItemIds.query(),
				telegramTrpc.telegram.store.balance.query(),
			]);
			if (requested !== type) return;
			popularItems = popular.rows as Item[];
			recentItems = recent.rows as Item[];
			cheapestItems = cheapest.rows as Item[];
			ownedIds = owned;
			equippedIds = equipped;
			balance = myBalance;
			homeLoadedOnce = true;
		} catch {
			if (requested === type) homeFailed = true;
		}
	}

	async function loadGiroTier() {
		giroLoading = true;
		try {
			giroTier = await telegramTrpc.telegram.store.giroTier.query();
		} catch {
			giroError = t.store.drawsFailed;
		} finally {
			giroLoading = false;
		}
	}

	async function buyGiro() {
		giroConfirming = false;
		giroPurchasing = true;
		giroError = null;
		try {
			const result = await telegramTrpc.telegram.store.buyGiroTier.mutate();
			if (!result.ok) {
				if (result.reason === 'insufficient_funds') {
					giroError = t.common.notEnoughCoins;
				} else {
					await loadGiroTier(); // exhausted/race - re-fetch so the panel shows the real current state
				}
				return;
			}
			await loadGiroTier();
			balance = await telegramTrpc.telegram.store.balance.query();
		} catch {
			giroError = t.common.purchaseFailed;
		} finally {
			giroPurchasing = false;
		}
	}

	// separate from storefrontCards.length: an empty storefront is a valid answer, and keying the effect below off "no cards yet" refetched it forever
	let storefrontLoaded = $state(false);
	let storefrontFailed = $state(false);

	async function loadStorefront() {
		storefrontLoading = true;
		storefrontFailed = false;
		try {
			const result = await telegramTrpc.telegram.storefront.list.query();
			storefrontCards = result.cards;
			storefrontEntries = result.entries;
			storefrontResetsAt = result.resetsAt;
			storefrontLoaded = true;
		} catch {
			storefrontFailed = true;
		} finally {
			storefrontLoading = false;
		}
	}

	function formatResetIn(resetsAt: string): string {
		const diffMs = new Date(resetsAt).getTime() - Date.now();
		const hours = Math.max(0, Math.floor(diffMs / (1000 * 60 * 60)));
		const minutes = Math.max(0, Math.floor((diffMs % (1000 * 60 * 60)) / (1000 * 60)));
		return `${hours}h ${minutes}min`;
	}

	function queryForSection(section: Section) {
		return section === 'popular' ? telegramTrpc.telegram.store.popular
			: section === 'recent' ? telegramTrpc.telegram.store.recent
			: telegramTrpc.telegram.store.cheapest;
	}

	function sectionTitle(section: Section) {
		return t.store[section];
	}

	function openSection(section: Section) {
		expandedSection = section;
		expanded.items = [];
		expanded.reset();
	}

	$effect(() => {
		type;
		expandedSection = null;
		loadHome();
	});

	$effect(() => {
		if (search.current) results.reset();
	});

	$effect(() => {
		if (mode === 'cards' && !giroTier) loadGiroTier();
	});

	$effect(() => {
		if (mode === 'cards' && !storefrontLoaded && !storefrontFailed && !storefrontLoading) loadStorefront();
	});

	function show(next: typeof mode, nextType = type) {
		selectedItem = selectedStorefrontCard = buying = undefined;
		mode = next;
		type = nextType;
		if (next === 'prestige') loadShop();
	}

	function isOwned(id: number) {
		return ownedIds.includes(id);
	}

	function isEquipped(item: Item) {
		return equippedIds[item.type] === item.id;
	}
</script>

{#snippet storefrontGrid(items: StorefrontItem[])}
	<div class="grid grid-cols-3 gap-2 p-4 lg:grid-cols-[repeat(auto-fill,minmax(9.5rem,1fr))] lg:gap-4">
		{#each items as card (card.id)}
			<button
				type="button"
				onclick={() => { selectedItem = buying = undefined; selectedStorefrontCard = card; }}
				class="ios:rounded-2xl material:rounded-xl relative {shapeOf(card)} overflow-hidden border-2 border-transparent bg-black/5 dark:bg-white/5"
				class:opacity-40={card.alreadyBought}
			>
				{#if card.imageUrl}
					<img src={assetUrl(card.imageUrl)} alt={card.name} loading="lazy" class="absolute inset-0 h-full w-full object-cover" />
				{/if}
				{#if card.alreadyBought}
					<div class="absolute inset-x-0 bottom-0 bg-black/60 p-1 text-center text-xs text-white">{t.store.owned}</div>
				{/if}
			</button>
		{/each}
	</div>
{/snippet}

{#snippet searchbar()}
	<Searchbar value={searchQuery} onInput={(e: Event) => (searchQuery = (e.target as HTMLInputElement).value)} onClear={() => (searchQuery = '')} placeholder={t.common.search} />
{/snippet}

{#snippet segment(label: string, active: boolean, onClick: () => void)}
	<SegmentedButton class="px-0! {prestigeOpen ? 'text-xs! tracking-tight!' : 'text-[13px]!'} whitespace-nowrap" {active} {onClick}>{label}</SegmentedButton>
{/snippet}

{#snippet detail()}
	{#if selectedItem}
		{#key selectedItem.id}<StoreItemDetailView
			item={selectedItem}
			owned={isOwned(selectedItem.id)}
			{balance}
			onBack={() => (selectedItem = undefined)}
			onChanged={loadHome}
		/>{/key}
	{:else if shop && buying}
		{#if typeof buying === 'object'}
			<DesignView design={buying} prestige={shop.prestige} onBack={() => (buying = undefined)} onBought={() => onBought()} />
		{:else if buying === 'collection'}
			<CollectionView {shop} onBack={() => (buying = undefined)} onPicked={() => onBought()} />
		{:else}
			<UpgradeView id={buying} {shop} onBack={() => (buying = undefined)} {onBought} onPickCollection={() => (buying = 'collection')} />
		{/if}
	{/if}
{/snippet}

{#snippet switcher()}
	<!-- keyed: the highlight is only measured when the active one changes, and the last button comes later -->
	{#key prestigeOpen}<Segments class="lg:w-lg! lg:max-w-full">
		{@render segment(t.store.backgrounds, mode === 'store' && type === 'background', () => show('store', 'background'))}
		{@render segment(t.store.stickers, mode === 'store' && type === 'sticker', () => show('store', 'sticker'))}
		{@render segment(t.store.designs, mode === 'store' && type === 'profile', () => show('store', 'profile'))}
		{@render segment(t.store.cards, mode === 'cards', () => show('cards'))}
		{#if prestigeOpen}{@render segment(t.prestige.title, mode === 'prestige', () => show('prestige'))}{/if}
	</Segments>{/key}
{/snippet}

{#snippet itemCard(item: Item)}
	<StoreItemCard {item} open={selectedItem?.id === item.id} owned={isOwned(item.id)} equipped={isEquipped(item)} onOpen={(i) => (selectedItem = i as Item)} />
{/snippet}

{#snippet section(name: Section, list: Item[])}
	<BlockTitle>
		<span>{sectionTitle(name)}</span>
		<Link onClick={() => openSection(name)}>{t.common.seeMore}</Link>
	</BlockTitle>
	<div class="flex gap-4 overflow-x-auto p-4 {GRID}">
		{#each list as item (item.id)}
			<div class="w-64 shrink-0 lg:w-auto">{@render itemCard(item)}</div>
		{/each}
	</div>
{/snippet}

{#if (selectedItem || (shop && buying)) && !wide.current}
	{@render detail()}
{:else}
<Page class="pb-safe-24">
	<Navbar {...topbar} title={wide.current ? switcher : t.store.title} subnavbar={mode === 'store' ? searchbar : undefined}>
		{#snippet right()}
			{#if mode === 'prestige'}
				{#if shop}<div class="p-4 text-sm"><b>{num(shop.prestige)}</b> 🌀</div>{/if}
			{:else if homeLoadedOnce && !wide.current}<div class="p-4 text-sm">{coins(balance)}</div>{/if}
		{/snippet}
	</Navbar>
	{#if !wide.current}<div class="p-4">{@render switcher()}</div>{/if}

	{#if mode === 'prestige'}
		{#if shopFailed}
			<LoadError onRetry={loadShop} />
		{:else if !shop}
			<div class="flex justify-center p-8"><Preloader /></div>
		{:else}
			<PrestigeShop {shop} onOpen={(what) => (buying = what)} />
		{/if}
	{:else if mode === 'cards'}
		<WantedCard onHandedIn={loadHome} />

		<BlockTitle>{t.store.buyDraws}</BlockTitle>
		{#if giroLoading && !giroTier}
			<div class="flex justify-center p-8"><Preloader /></div>
		{:else if giroTier}
			<Block>
				<Card outline class="m-0!">
					{#if giroTier.exhausted}
						<div class="text-black dark:text-white">
							{fill(t.store.drawsSoldOut, { time: new Date(giroTier.resetsAt).toLocaleTimeString(HTML_LANG[locale], { hour: '2-digit', minute: '2-digit' }) })}
						</div>
					{:else}
						<div class="font-bold text-black dark:text-white">{fill(t.store.draws, { count: giroTier.giros ?? 0 })}</div>
						<div class="mt-1 text-sm text-black/55 dark:text-white/55">{coins(giroTier.price ?? 0)}</div>
						{#if giroError}<p class="mt-2 text-red-500">{giroError}</p>{/if}
						<Button rounded class="mt-4" disabled={giroPurchasing || balance < (giroTier.price ?? 0)} onClick={() => (giroConfirming = true)}>
							{#if giroPurchasing}
								<Preloader colors={{ iconIos: 'text-white', iconMaterial: 'text-white' }} class="h-4 w-4" />
							{:else}
								{t.store.buy}
							{/if}
						</Button>
					{/if}
				</Card>
			</Block>
		{:else}
			<LoadError message={giroError ?? undefined} onRetry={loadGiroTier} />
		{/if}

		<BlockTitle>
			{t.store.legendaries}
			{#if storefrontResetsAt}
				<span class="text-sm font-normal text-black/55 dark:text-white/55">
					{fill(t.store.resetsIn, { time: formatResetIn(storefrontResetsAt) })}
				</span>
			{/if}
		</BlockTitle>
		{#if storefrontLoading && !storefrontLoaded}
			<div class="flex justify-center p-8"><Preloader /></div>
		{:else if storefrontFailed}
			<LoadError onRetry={loadStorefront} />
		{:else if storefrontCards.length === 0}
			<div class="p-8 text-center text-black/55 dark:text-white/55">{t.store.noLegendaries}</div>
		{:else}
			{@render storefrontGrid(storefrontCards)}
		{/if}
		{#if storefrontEntries.length > 0}
			<BlockTitle>{t.store.legendaryRecords}</BlockTitle>
			{@render storefrontGrid(storefrontEntries)}
		{/if}
	{:else if search.current}
		{#if results.resetLoading}
			<div class="flex justify-center p-8"><Preloader /></div>
		{:else if results.error && results.items.length === 0}
			<LoadError onRetry={results.reset} />
		{:else if results.items.length === 0}
			<div class="p-8 text-center text-black/55 dark:text-white/55">{t.common.nothingFound}</div>
		{:else}
			<div class="grid grid-cols-2 gap-4 p-4 {GRID}">
				{#each results.items as item (item.id)}
					{@render itemCard(item)}
				{/each}
			</div>
			<InfiniteScrollSentinel list={results} />
		{/if}
	{:else if expandedSection}
		<BlockTitle>
			<span>{sectionTitle(expandedSection)}</span>
			<Link onClick={() => (expandedSection = null)}>{t.common.back}</Link>
		</BlockTitle>
		{#if expanded.resetLoading}
			<div class="flex justify-center p-8"><Preloader /></div>
		{:else if expanded.error && expanded.items.length === 0}
			<LoadError onRetry={expanded.reset} />
		{:else}
			<div class="grid grid-cols-2 gap-4 p-4 {GRID}">
				{#each expanded.items as item (item.id)}
					{@render itemCard(item)}
				{/each}
			</div>
			<InfiniteScrollSentinel list={expanded} />
		{/if}
	{:else if homeFailed}
		<LoadError onRetry={loadHome} />
	{:else if !homeLoadedOnce}
		<div class="flex justify-center p-8"><Preloader /></div>
	{:else}
		{@render section('popular', popularItems)}
		{@render section('recent', recentItems)}
		{@render section('cheapest', cheapestItems)}
	{/if}
</Page>
{/if}

{#if (selectedItem || (shop && buying)) && wide.current}
	<SidePanel bare onClose={() => (selectedItem = buying = undefined)}>{@render detail()}</SidePanel>
{/if}

<StorefrontCardDetailView
	card={selectedStorefrontCard}
	{balance}
	onBack={() => (selectedStorefrontCard = undefined)}
	onChanged={() => { loadStorefront(); loadHome(); }}
/>

<Dialog opened={giroConfirming} onBackdropClick={() => (giroConfirming = false)}>
	{#snippet title()}{t.common.confirmPurchase}{/snippet}
	{#if giroTier && !giroTier.exhausted}
		{fill(t.store.confirmDraws, { count: giroTier.giros ?? 0, price: num(giroTier.price ?? 0) })}
	{/if}
	{#snippet buttons()}
		<DialogButton onClick={() => (giroConfirming = false)}>{t.common.cancel}</DialogButton>
		<DialogButton strong onClick={buyGiro}>{t.common.confirm}</DialogButton>
	{/snippet}
</Dialog>
