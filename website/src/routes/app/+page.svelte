<script lang="ts">
	import { page } from '$app/state';
	import { Tabbar, TabbarLink, ToolbarPane, Icon } from 'konsta/svelte';
	import { RectangleStackFill, BookFill, BagFill, PersonFill, HammerFill, ArrowRightArrowLeft } from 'framework7-icons/svelte';
	import CardsTab from '$lib/components/app/CardsTab.svelte';
	import ColecoesTab from '$lib/components/app/ColecoesTab.svelte';
	import LojaTab from '$lib/components/app/LojaTab.svelte';
	import InventarioTab from '$lib/components/app/InventarioTab.svelte';
	import MarketTab from '$lib/components/app/MarketTab.svelte';
	import { loadShelf, shelf } from '$lib/app/shelf.svelte';
	import { loadMarket, market } from '$lib/app/market.svelte';
	import { t } from '$lib/app/texts';

	type Tab = 'cards' | 'card' | 'colecoes' | 'loja' | 'leilao' | 'inventario';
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
</script>

{#if activeTab === 'cards' || activeTab === 'card'}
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

<Tabbar labels icons class="left-0 bottom-0 fixed">
	<ToolbarPane>
		<TabbarLink active={activeTab === 'cards'} onclick={() => (activeTab = 'cards')} label={t.cards.title}>
			{#snippet icon()}
				<Icon>
					{#snippet ios()}
						<RectangleStackFill class="w-6 h-6" />
					{/snippet}
				</Icon>
			{/snippet}
		</TabbarLink>
		<TabbarLink active={activeTab === 'colecoes'} onclick={() => (activeTab = 'colecoes')} label={t.collections.title}>
			{#snippet icon()}
				<Icon>
					{#snippet ios()}
						<BookFill class="w-6 h-6" />
					{/snippet}
				</Icon>
			{/snippet}
		</TabbarLink>
		<TabbarLink active={activeTab === 'loja'} onclick={() => (activeTab = 'loja')} label={t.store.title}>
			{#snippet icon()}
				<Icon>
					{#snippet ios()}
						<BagFill class="w-6 h-6" />
					{/snippet}
				</Icon>
			{/snippet}
		</TabbarLink>
		<TabbarLink active={activeTab === 'leilao'} onclick={() => (activeTab = 'leilao')} label={market.enabled ? t.market.title : t.auctions.title}>
			{#snippet icon()}
				<Icon>
					{#snippet ios()}
						{#if market.enabled}<ArrowRightArrowLeft class="w-6 h-6" />{:else}<HammerFill class="w-6 h-6" />{/if}
					{/snippet}
				</Icon>
			{/snippet}
		</TabbarLink>
		<TabbarLink active={activeTab === 'inventario'} onclick={() => (activeTab = 'inventario')} label={t.inventory.title}>
			{#snippet icon()}
				<Icon>
					{#snippet ios()}
						<PersonFill class="w-7 h-7" />
					{/snippet}
				</Icon>
			{/snippet}
		</TabbarLink>
	</ToolbarPane>
</Tabbar>
