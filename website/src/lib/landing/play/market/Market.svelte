<script lang="ts">
	import { beforeNavigate } from '$app/navigation';
	import { page } from '$app/state';
	import type { Locale } from '@girae/i18n';
	import { HTML_LANG, localized, type SiteTexts } from '#lib/i18n.ts';
	import type { MarketPage } from '#lib/server/player/market.ts';
	import Announce from './Announce.svelte';
	import Auctions from './Auctions.svelte';
	import Back from './Back.svelte';
	import Compose from './Compose.svelte';
	import Home from './Home.svelte';
	import { news } from './items.svelte';
	import Listings from './Listings.svelte';
	import Offers from './Offers.svelte';

	let { market, coins }: { market: MarketPage; coins: number } = $props();
	const locale = $derived(page.data.locale as Locale);
	const t = $derived((page.data.site as SiteTexts).market);
	const shown = $derived(market.shown);
	const to = (path = '') => localized(`/beta/mercado${path}`, locale);
	const tabs = $derived([
		...(market.trades ? [
			{ href: to(), text: t.tabs.paraVoce, here: !market.tab },
			{ href: to('/propostas'), text: t.tabs.propostas, here: market.tab === 'propostas', count: market.waiting },
			{ href: to('/anuncios'), text: t.tabs.anuncios, short: t.tabs.anunciosShort, here: market.tab === 'anuncios' },
		] : []),
		{ href: to('/leiloes'), text: t.tabs.leiloes, here: market.tab === 'leiloes' },
	]);
	const auctions = $derived(market.tab === 'leiloes');
	// on a phone an open trade or auction takes the whole page
	const alone = $derived(shown.view === 'compose' || ((shown.view === 'offers' || shown.view === 'auctions') && shown.asked));
	const query = $derived(page.url.searchParams.get('q') ?? '');
	// svelte-ignore state_referenced_locally
	let searching = $state(!!query);
	let field = $state<HTMLInputElement>();
	const search = () => {
		searching = true;
		requestAnimationFrame(() => field?.focus());
	};
	beforeNavigate(() => { news.said = ''; });
</script>

{#if shown.view === 'announce'}
	<p class="said" role="status">{news.said}</p>
	<Announce {shown} trades={market.trades} />
{:else}
	<div class={{ heading: true, alone }}>
		<h1 class="title">{t.title}</h1>
		{#if !searching}<button class="btn find" aria-label={t.openSearch} onclick={search}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5" /><path d="M15.5 15.5 21 21" /></svg></button>{/if}
		<a class="btn pink" href={to(auctions ? '/anunciar?tipo=leilao' : '/anunciar')}>{t.announce}</a>
	</div>
	<div class={{ under: true, alone }}>
		<nav aria-label={t.title}>
			{#each tabs as tab (tab.href)}
				<a href={tab.href} aria-current={tab.here ? 'page' : undefined}>{#if tab.short}<span class="long">{tab.text}</span><span class="brief">{tab.short}</span>{:else}{tab.text}{/if}{#if tab.count}{' '}<i>{tab.count.toLocaleString(HTML_LANG[locale])}</i>{/if}</a>
			{/each}
		</nav>
		<form class={{ searching }} action={to(auctions ? '/leiloes' : '')} role="search">
			<input bind:this={field} type="search" name="q" maxlength="100" value={query} placeholder={auctions ? t.searchAuctions : t.search} aria-label={auctions ? t.searchAuctions : t.search} />
		</form>
	</div>
	<p class="said" role="status">{news.said}</p>
	{#if shown.view === 'home' || shown.view === 'search' || shown.view === 'holders'}<Home {shown} waiting={market.waiting} />
	{:else if shown.view === 'offers'}<Offers {shown} />
	{:else if shown.view === 'listings'}<Listings {shown} />
	{:else if shown.view === 'auctions'}<Auctions {shown} {coins} />
	{:else if shown.trade}
		<Back href={shown.trade.offer ? to(`/propostas?proposta=${shown.trade.offer.id}`) : to()} text={shown.trade.offer ? t.tabs.propostas : t.tabs.paraVoce} />
		{#key page.url.search}<Compose shown={{ ...shown, trade: shown.trade }} />{/key}
	{:else}<Back href={to()} text={t.tabs.paraVoce} /><p class="gone">{t.notFound}</p>{/if}
{/if}

<style>
	.heading {
		display: flex;
		align-items: center;
		gap: 1rem;
		padding: 2rem var(--gut) 1rem;
	}
	h1 {
		flex: 1;
	}
	.find {
		display: none;
	}
	.under {
		display: flex;
		align-items: center;
		gap: 2rem;
		padding: 0 var(--gut);
		border-bottom: 3px solid var(--fg);
	}
	nav {
		display: flex;
		flex: 1;
		align-self: end;
		gap: 1.9rem;
	}
	nav a {
		padding: 0.7rem 0 0.8rem;
		font-weight: 800;
		font-size: 1.2rem;
		white-space: nowrap;
		text-decoration: none;
	}
	nav a[aria-current] {
		box-shadow: inset 0 -5px 0 0 var(--magenta);
	}
	nav i {
		display: inline-grid;
		place-items: center;
		min-width: 1.5rem;
		height: 1.5rem;
		padding: 0 0.35rem;
		border-radius: 1rem;
		background: var(--magenta);
		color: var(--ink);
		font: 800 0.9375rem/1 'Girae Text', Arial, sans-serif;
	}
	.brief {
		display: none;
	}
	form {
		width: 21rem;
		padding-bottom: 0.6rem;
	}
	input {
		margin: 0;
	}
	.said {
		max-width: none;
		padding: 0.8rem var(--gut);
		font-weight: 700;
	}
	.said:empty {
		display: none;
	}
	.gone {
		padding: 2rem var(--gut);
	}
	@media (max-width: 1100px) {
		form {
			width: 15rem;
		}
		nav {
			gap: 1.2rem;
		}
	}
	@media (max-width: 820px) {
		.heading {
			gap: 0.6rem;
			padding: 1.2rem var(--gut) 0.6rem;
		}
		.heading .btn {
			min-height: 2.75rem;
			padding: 0 1rem;
			font-size: 1.1rem;
		}
		.heading .find {
			display: grid;
			place-items: center;
			padding: 0 0.7rem;
		}
		.find svg {
			width: 1.4rem;
		}
		.alone {
			display: none;
		}
		.under:not(.alone) {
			display: flex;
			flex-direction: column-reverse;
			align-items: stretch;
			gap: 0;
		}
		nav {
			align-self: stretch;
			justify-content: space-between;
			gap: 0.5rem;
		}
		nav a {
			font-size: 1rem;
		}
		nav i {
			min-width: 1.3rem;
			height: 1.3rem;
			font-size: 0.875rem;
		}
		.long {
			display: none;
		}
		.brief {
			display: inline;
		}
		form {
			display: none;
			width: 100%;
		}
		.searching {
			display: block;
		}
	}
	@media (max-width: 360px) {
		h1.title {
			font-size: 1.5rem;
			overflow-wrap: normal;
		}
		.heading .btn {
			padding: 0 0.6rem;
			font-size: 1rem;
		}
		nav {
			gap: 0.3rem;
		}
		nav a {
			font-size: 0.875rem;
		}
	}
</style>
