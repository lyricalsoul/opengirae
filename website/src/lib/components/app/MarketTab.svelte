<script lang="ts">
	import { Page, SegmentedButton } from 'konsta/svelte';
	import { market, type Screen } from '#lib/app/market.svelte.ts';
	import { t } from '#lib/app/texts.ts';
	import { wide } from '#lib/app/wide.svelte.ts';
	import LeilaoTab from './LeilaoTab.svelte';
	import Segments from './Segments.svelte';
	import HoldersView from './market/HoldersView.svelte';
	import MarketHome from './market/MarketHome.svelte';
	import MyListingsView from './market/MyListingsView.svelte';
	import NewListingView from './market/NewListingView.svelte';
	import OffersView from './market/OffersView.svelte';
	import TradeView from './market/TradeView.svelte';

	let { initialAuctionId }: { initialAuctionId?: number } = $props();

	let section = $state<'trades' | 'auctions'>(initialAuctionId ? 'auctions' : 'trades');
	// the screens on top of the home, the last one is showing
	let screens = $state<Screen[]>([]);
	const screen = $derived(screens.at(-1));

	// another tab or a link asked for something, even while this one is already open
	$effect(() => {
		if (!market.open) return;
		section = 'trades';
		screens = market.open === 'home' ? [] : [market.open];
		market.open = undefined;
	});

	const open = (next: Screen) => (screens = [...screens, next]);
	const back = () => (screens = screens.slice(0, -1));
	let trades = $state(0);
	function home() {
		screens = [];
		trades++;
	}
</script>

{#snippet switcher()}
	<Segments class="mx-4! mt-4 w-auto! lg:max-w-96">
		<SegmentedButton active={section === 'trades'} onClick={() => (section = 'trades')}>{t.market.trades}</SegmentedButton>
		<SegmentedButton active={section === 'auctions'} onClick={() => (section = 'auctions')}>{t.auctions.many}</SegmentedButton>
	</Segments>
{/snippet}

{#snippet opened()}
	{#key screen}
	{#if screen?.name === 'offers'}
		<OffersView onBack={back} onOpen={open} />
	{:else if screen?.name === 'listings'}
		<MyListingsView onBack={back} onOpen={open} />
	{:else if screen?.name === 'new'}
		<NewListingView want={screen.want} onBack={back} onDone={() => (screens = [{ name: 'listings' }])} />
	{:else if screen?.name === 'item'}
		<HoldersView item={screen.item} onBack={back} onOpen={open} />
	{:else if screen}
		<TradeView target={screen} onBack={back} onDone={home} />
	{/if}
	{/key}
{/snippet}

{#if !market.enabled}
	<LeilaoTab {initialAuctionId} />
{:else if section === 'auctions'}
	<LeilaoTab {initialAuctionId} {switcher} />
{:else if wide.current}
	<div class="flex h-full">
		<div class="relative w-104 shrink-0 border-r border-black/10 dark:border-white/10">
			<!-- drawn again after a trade, since it may have taken what a listing asked for -->
			{#key trades}<MarketHome {switcher} {screen} onOpen={(next) => (screens = [next])} />{/key}
		</div>
		<div class="relative min-w-0 flex-1">
			{#if screen}
				{@render opened()}
			{:else}
				<Page class="flex items-center justify-center p-8 text-center text-black/55 dark:text-white/55">{t.market.openOne}</Page>
			{/if}
		</div>
	</div>
{:else if !screen}
	<MarketHome {switcher} onOpen={open} />
{:else}
	{@render opened()}
{/if}
