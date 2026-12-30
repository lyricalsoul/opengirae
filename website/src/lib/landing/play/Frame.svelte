<script lang="ts">
	import type { Snippet } from 'svelte';
	import { page } from '$app/state';
	import { fill, plural, type Locale } from '@girae/i18n';
	import { HTML_LANG, localized, type SiteTexts } from '$lib/i18n';
	import type { Purse } from '$lib/server/player/draws';
	import mark from '../art/mark.svg?url';
	import Lights from '../Lights.svelte';
	import { listen, news } from './live.svelte';
	import '../landing.css';
	import './play.css';

	// what is around every page of the web app
	// without a purse the player is banned, and `message` says why
	let { name, purse, message, children }: { name: string; purse?: Purse; message?: string | null; children: Snippet } = $props();
	const locale = $derived(page.data.locale as Locale);
	const site = $derived(page.data.site as SiteTexts);
	const t = $derived(site.draw);
	const other = $derived<Locale>(locale === 'pt' ? 'en' : 'pt');
	const num = (n: number) => n.toLocaleString(HTML_LANG[locale]);
	const coins = $derived(purse && fill(t.coins, { coins: num(purse.coins) }));
	const draws = $derived(purse && fill(plural(locale, t.draws, purse.left), { count: num(purse.left) }));

	const at = $derived(/\/beta\/(card|notificacoes)?/.exec(page.url.pathname)?.[1]);
	const current = (here: boolean) => (here ? 'page' : undefined);

	const unread = $derived(news.now?.unread ?? (page.data.unread as number));
	const bell = $derived(unread ? fill(plural(locale, site.notices.bell, unread), { count: num(unread) }) : site.notices.title);
	$effect(() => (purse ? listen() : undefined));

	let menu = $state<HTMLDetailsElement>();
	let problem = $state('');
	async function leave() {
		const res = await fetch('/api/player/logout', { method: 'POST' }).catch(() => null);
		if (res?.ok) location.assign(localized('/beta/entrar', locale));
		else problem = t.signOutFailed;
	}
</script>

<svelte:window onclick={(e) => { if (menu && !menu.contains(e.target as Node)) menu.open = false; }} />

<div class="app">
	<header class="top">
		<a class="mark ink" href={localized('/beta/girar', locale)} aria-label="giraê"><img src={mark} alt="" width="619" height="301" /></a>
		<nav aria-label={site.header.nav}>
			<a href={localized('/beta/girar', locale)} aria-current={current(!at)}>{t.title}</a>
			<a href={localized('/beta/cards', locale)} aria-current={current(at === 'card')}>{t.cards}</a>
		</nav>
		{#if purse}
			<b class="left">{draws}</b>
			<b class="coins">{coins}</b>
			<a class="bell" href={localized('/beta/notificacoes', locale)} aria-label={bell} aria-current={current(at === 'notificacoes')}>
				<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 17V10a6 6 0 0 1 12 0v7l2 1H4z" /><path d="M10 21.5h4" /></svg>
				{#if unread}<b>{unread > 99 ? '99+' : unread}</b>{/if}
			</a>
		{/if}
		<details bind:this={menu}>
			<summary>{name}</summary>
			<div>
				{#if purse}<b>{draws}<br />{coins}</b>{/if}
				<a href="{page.url.pathname}?lang={other}" lang={HTML_LANG[other]} hreflang={HTML_LANG[other]} data-sveltekit-reload>{site.header.otherLanguage}</a>
				<!-- the app has its own styles, so it's a new page -->
				<a href="/app?tab=loja" data-sveltekit-reload>{t.rest}</a>
				<Lights />
				<button onclick={leave}>{t.signOut}</button>
				<p role="alert">{problem}</p>
			</div>
		</details>
	</header>
	<main>{#if purse}{#key page.url.pathname}{@render children()}{/key}{:else}<p class="banned">{message || t.banned}</p>{/if}</main>
</div>

<style>
	/* Mona Sans, cut down to the letters used here. OFL.txt */
	@font-face {
		font-family: 'Girae Text';
		src: url('./text.woff2') format('woff2');
		font-weight: 500 900;
		font-display: swap;
	}
	@font-face {
		font-family: 'Girae Title';
		src: url('./title.woff2') format('woff2');
		font-weight: 900;
		font-style: italic;
		font-display: swap;
	}
	.app {
		--gut: max(clamp(1.25rem, 4vw, 4rem), calc(50vw - 40rem));
		--bar: 4.25rem;
		font-family: 'Girae Text', Helvetica, Arial, sans-serif;
	}
	.banned {
		padding: 3rem var(--gut);
		font-size: 1.5rem;
		font-weight: 700;
	}
	.top {
		position: relative;
		inset: auto;
		z-index: 5;
		gap: 0.5rem 1.5rem;
		min-height: var(--bar);
		padding: 0 var(--gut);
		border-bottom: 3px solid var(--fg);
		font-size: 1.0625rem;
	}
	.top .mark {
		width: 5.4rem;
		flex: none;
	}
	.top nav {
		gap: 0.25rem;
		margin-right: auto;
	}
	.top nav a {
		padding: 0 0.7rem;
		text-decoration: none;
	}
	.top nav a:hover {
		text-decoration: underline;
	}
	.top nav [aria-current] {
		background: var(--magenta);
		color: var(--ink);
	}
	.top b {
		white-space: nowrap;
		font-variant-numeric: tabular-nums;
	}
	.top .bell {
		display: flex;
		align-items: center;
		gap: 0.3rem;
		width: auto;
		min-width: 2.75rem;
		min-height: 2.75rem;
		justify-content: center;
		padding: 0;
		text-decoration: none;
	}
	.bell svg {
		width: 1.5rem;
		flex: none;
	}
	.bell b {
		min-width: 1.5rem;
		padding: 0 0.35rem;
		border-radius: 0.45rem;
		background: var(--magenta);
		color: var(--ink);
		font-size: 0.9375rem;
		font-weight: 900;
		line-height: 1.5rem;
		text-align: center;
	}
	details {
		position: relative;
		min-width: 0;
	}
	summary {
		list-style: none;
		line-height: 2.75rem;
		max-width: 12rem;
		overflow: hidden;
		white-space: nowrap;
		text-overflow: ellipsis;
		font-weight: 700;
		text-decoration: underline;
		text-underline-offset: 0.2em;
		cursor: pointer;
	}
	summary::-webkit-details-marker {
		display: none;
	}
	details div {
		position: absolute;
		right: 0;
		top: calc(100% + 0.5rem);
		display: grid;
		justify-items: start;
		width: max-content;
		max-width: 16rem;
		padding: 0.6rem 1.25rem;
		border: 3px solid var(--fg);
		border-radius: 0.6rem;
		background: var(--bg);
	}
	details div > :is(a, :global(button)) {
		display: flex;
		align-items: center;
		min-height: 2.75rem;
		font-weight: 700;
	}
	details div > b {
		display: none;
	}
	details p:empty {
		display: none;
	}
	@media (max-width: 820px) {
		.top {
			gap: 0.75rem;
			font-size: 1rem;
		}
		.top .mark {
			width: 4rem;
		}
		.top nav {
			flex-wrap: nowrap;
		}
		.top nav a {
			padding: 0 0.45rem;
		}
		.top nav > * {
			font-size: 1rem;
		}
		.top > :is(.left, .coins) {
			display: none;
		}
		details div > b {
			display: block;
			padding: 0.6rem 0;
		}
		summary {
			max-width: 5.5rem;
		}
	}
</style>
