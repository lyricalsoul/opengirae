<script lang="ts">
	import { page } from '$app/state';
	import { Tabbar, TabbarLink, ToolbarPane, Icon } from 'konsta/svelte';
	import { RectangleStackFill, BookFill, BagFill, PersonFill, HammerFill, ArrowRightArrowLeft } from 'framework7-icons/svelte';
	import CardsTab from '#lib/components/app/CardsTab.svelte';
	import ColecoesTab from '#lib/components/app/ColecoesTab.svelte';
	import LojaTab from '#lib/components/app/LojaTab.svelte';
	import InventarioTab from '#lib/components/app/InventarioTab.svelte';
	import MarketTab from '#lib/components/app/MarketTab.svelte';
	import AccountSection from '#lib/components/app/AccountSection.svelte';
	import SidePanel from '#lib/components/app/SidePanel.svelte';
	import Sidebar from '#lib/components/app/Sidebar.svelte';
	import { loadShelf, shelf } from '#lib/app/shelf.svelte.ts';
	import { loadMarket, market } from '#lib/app/market.svelte.ts';
	import { auth } from '#lib/app/auth.svelte.ts';
	import { wide } from '#lib/app/wide.svelte.ts';
	import { t } from '#lib/app/texts.ts';

	type Tab = 'cards' | 'colecoes' | 'loja' | 'leilao' | 'inventario';
	const TABS: Tab[] = ['cards', 'colecoes', 'loja', 'leilao', 'inventario'];

	const requestedTab = page.url.searchParams.get('tab');
	// links from the bot: startapp=trocas opens the market, startapp=troca_12 an offer, startapp=pastas the pastas
	const [, tradeLink, offerId] = /^(trocas|troca_(\d{1,9}))$/.exec(page.url.searchParams.get('id') ?? '') ?? [];
	const initialTab = tradeLink ? 'leilao' : TABS.includes(requestedTab as Tab) ? (requestedTab as Tab) : 'cards';
	if (tradeLink) market.open = offerId ? { name: 'trade', offerId: Number(offerId) } : 'home';

	if (page.url.searchParams.get('id') === 'pastas') shelf.onFolders = true;

	loadShelf();
	const marketLoaded = loadMarket();

	let activeTab = $state<Tab>(initialTab);
	$effect(() => {
		if (market.open) activeTab = 'leilao';
	});

	let idParam = $derived(page.url.searchParams.get('id'));
	// `id` belongs to the tab the app was opened on: after a tab change it would be read as something else
	let viewingUserId = $derived(initialTab === 'cards' && idParam && /^\d+$/.test(idParam) ? parseInt(idParam, 10) : undefined);
	let initialAuctionId = $derived(initialTab === 'leilao' && idParam && /^\d+$/.test(idParam) ? parseInt(idParam, 10) : undefined);

	const tabs = $derived([
		{ id: 'cards' as const, label: t.cards.title, icon: RectangleStackFill },
		{ id: 'colecoes' as const, label: t.collections.title, icon: BookFill },
		{ id: 'loja' as const, label: t.store.title, icon: BagFill },
		{ id: 'leilao' as const, label: market.enabled ? t.market.title : t.auctions.title, icon: market.enabled ? ArrowRightArrowLeft : HammerFill },
		{ id: 'inventario' as const, label: t.inventory.title, icon: PersonFill },
	]);

	let accountOpen = $state(false);
	function openTab(tab: Tab) {
		accountOpen = false;
		activeTab = tab;
	}
</script>

<!-- none of this has a box of its own on a phone. each page fills the nearest positioned parent -->
<div class="lg:fixed lg:inset-0 lg:flex">
	{#if wide.current}
		<Sidebar {tabs} active={activeTab} onOpen={openTab} onAccount={auth.surface === 'browser' && auth.player ? () => (accountOpen = true) : undefined} />
	{/if}
	<div class="lg:relative lg:min-w-0 lg:flex-1 lg:has-[[data-panel]]:mr-88 [&>.k-page]:lg:px-[max(0px,calc((100%-80rem)/2))]">
		{#if activeTab === 'cards'}
			<CardsTab {viewingUserId} />
		{:else if activeTab === 'colecoes'}
			{#key shelf.kind}<ColecoesTab kind={shelf.kind} />{/key}
		{:else if activeTab === 'loja'}
			<LojaTab />
		{:else if activeTab === 'leilao'}
			<!-- which of the two it shows depends on the answer -->
			{#await marketLoaded then}<MarketTab {initialAuctionId} />{/await}
		{:else}
			<InventarioTab />
		{/if}
		{#if accountOpen && wide.current}<SidePanel onClose={() => (accountOpen = false)}><AccountSection /></SidePanel>{/if}
	</div>
</div>

<Tabbar labels icons class="left-0 bottom-0 fixed lg:hidden">
	<ToolbarPane>
		{#each tabs as tab (tab.id)}
			<TabbarLink active={activeTab === tab.id} onclick={() => openTab(tab.id)} label={tab.label}>
				{#snippet icon()}
					<Icon>
						{#snippet ios()}<tab.icon class={tab.id === 'inventario' ? 'w-7 h-7' : 'w-6 h-6'} />{/snippet}
					</Icon>
				{/snippet}
			</TabbarLink>
		{/each}
	</ToolbarPane>
</Tabbar>
