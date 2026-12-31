<script lang="ts">
	import { page } from '$app/state';
	import type { Locale } from '@girae/i18n';
	import { localized, type SiteTexts } from '#lib/i18n.ts';
	import type { View } from '#lib/server/player/market.ts';
	import AnnounceAuction from './AnnounceAuction.svelte';
	import AnnounceTrade from './AnnounceTrade.svelte';

	let { shown, trades }: { shown: View<'announce'>; trades: boolean } = $props();
	const locale = $derived(page.data.locale as Locale);
	const t = $derived((page.data.site as SiteTexts).market);
	const base = $derived(localized('/beta/mercado/anunciar', locale));
</script>

<div class="heading">
	<h1 class="title">{t.making.title}</h1>
	{#if trades}
		<nav aria-label={t.making.kind}>
			<a href={base} aria-current={shown.kind === 'trade' ? 'page' : undefined}>{t.making.trade}</a>
			<a href="{base}?tipo=leilao" aria-current={shown.kind === 'auction' ? 'page' : undefined}>{t.making.auction}</a>
		</nav>
	{/if}
	<a class="link" href={localized(shown.kind === 'auction' ? '/beta/mercado/leiloes' : '/beta/mercado', locale)}>{t.cancel}</a>
</div>
{#if shown.kind === 'trade'}<AnnounceTrade {shown} />{:else}<AnnounceAuction left={shown.left} />{/if}

<style>
	.heading {
		display: flex;
		align-items: center;
		gap: 2.2rem;
		padding: 1.8rem var(--gut) 1.4rem;
		border-bottom: 3px solid var(--fg);
	}
	nav {
		display: inline-flex;
		overflow: hidden;
		border: 4px solid var(--fg);
		border-radius: 0.75rem;
	}
	nav a {
		padding: 0.55rem 1.4rem;
		font-weight: 800;
		font-size: 1.15rem;
		text-decoration: none;
	}
	nav a[aria-current] {
		background: var(--fg);
		color: var(--bg);
	}
	.link {
		display: flex;
		align-items: center;
		margin-left: auto;
	}
	@media (max-width: 820px) {
		.heading {
			gap: 0.8rem;
			padding: 0.9rem var(--gut);
		}
		nav a {
			padding: 0.45rem 1rem;
			font-size: 1.05rem;
		}
		nav + .link,
		.link {
			flex: none;
		}
		.heading:has(nav) h1 {
			position: absolute;
			width: 1px;
			height: 1px;
			overflow: hidden;
			clip-path: inset(50%);
		}
	}
</style>
