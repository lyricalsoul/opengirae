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
	const current = (here?: boolean) => (here ? 'page' : undefined);

	// the ones in /app don't have a page here yet. it has its own styles, so going there loads a new page
	type Section = { href: string; text: string; here?: boolean; app?: boolean; icon: Snippet };
	const girar = $derived<Section>({ href: localized('/beta/girar', locale), text: t.title, here: !at, icon: lever });
	const sections = $derived<Section[]>([
		{ href: localized('/beta/cards', locale), text: t.cards, here: at === 'card', icon: cardsIcon },
		{ href: '/app?tab=loja', text: t.store, app: true, icon: bagIcon },
		{ href: '/app?tab=leilao', text: t.market, app: true, icon: arrowsIcon },
		{ href: '/app?tab=inventario', text: t.profile, app: true, icon: personIcon }
	]);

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

{#snippet cardsIcon()}<rect x="8.5" y="4" width="11" height="15" rx="1.5" transform="rotate(9 14 11.5)" /><path d="M6.6 7.2 4.3 7.9l3 11.6 2.2-.6" />{/snippet}
{#snippet bagIcon()}<path d="M4.5 9h15l-1 11.5h-13zM8.5 9V7a3.5 3.5 0 0 1 7 0v2" />{/snippet}
{#snippet arrowsIcon()}<path d="M4 8.5h15M15 4.5l4 4-4 4M20 16H5M9 12l-4 4 4 4" />{/snippet}
{#snippet personIcon()}<circle cx="12" cy="8" r="4" /><path d="M4.5 20.5c.8-4 3.8-6 7.5-6s6.7 2 7.5 6" />{/snippet}
{#snippet lever()}
	<path d="M26.5 22h6v18h-6z" fill="#fff" /><path d="M6 52l4-13q1-3 4-3h31q3 0 4 3l4 13z" fill="var(--magenta)" />
	<ellipse cx="29.5" cy="39" rx="9" ry="3" fill="var(--ink)" /><circle cx="29.5" cy="13" r="10.5" fill="#ff3b3b" /><path d="M24.5 11.5q1-4 4.5-4.5" stroke="#fff" />
{/snippet}

<div class="app">
	<header class="top">
		<a class="mark ink" href={localized('/beta/girar', locale)} aria-label="giraê"><img src={mark} alt="" width="619" height="301" /></a>
		<nav aria-label={site.header.nav}>
			{#each [girar, ...sections] as s (s.href)}<a href={s.href} aria-current={current(s.here)} data-sveltekit-reload={s.app || undefined}>{s.text}</a>{/each}
		</nav>
		{#if purse}
			<div class="purse"><b>{draws}</b><b>{coins}</b></div>
			<a class="bell" href={localized('/beta/notificacoes', locale)} aria-label={bell} aria-current={current(at === 'notificacoes')}>
				<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 17V10a6 6 0 0 1 12 0v7l2 1H4z" /><path d="M10 21.5h4" /></svg>
				{#if unread}<b>{unread > 99 ? '99+' : unread}</b>{/if}
			</a>
		{/if}
		<details bind:this={menu}>
			<summary>{name}</summary>
			<div>
				<a href="{page.url.pathname}?lang={other}" lang={HTML_LANG[other]} hreflang={HTML_LANG[other]} data-sveltekit-reload>{site.header.otherLanguage}</a>
				<Lights />
				<button onclick={leave}>{t.signOut}</button>
				<p role="alert">{problem}</p>
			</div>
		</details>
	</header>
	<main>{#if purse}{#key page.url.pathname}{@render children()}{/key}{:else}<p class="banned">{message || t.banned}</p>{/if}</main>
	<nav class="bottom" aria-label={site.header.nav}>
		{#each [sections[0], sections[1], girar, sections[2], sections[3]] as s (s.href)}
			<a class={{ lever: s === girar }} href={s.href} aria-current={current(s.here)} data-sveltekit-reload={s.app || undefined}>
				<svg viewBox={s === girar ? '0 0 59 54' : '0 0 24 24'} fill="none" stroke="currentColor" stroke-width={s === girar ? 3.5 : 2.4} stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">{@render s.icon()}</svg>
				<span>{s.text}</span>
			</a>
		{/each}
	</nav>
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
		--bottom: 0px;
		--room: calc(100svh - var(--bar) - var(--bottom));
		font-family: 'Girae Text', Helvetica, Arial, sans-serif;
	}
	.banned {
		padding: 3rem var(--gut);
		font-size: 1.5rem;
		font-weight: 700;
	}
	/* what gets the focus doesn't stop under the bars */
	:global(html:has(.app)) {
		scroll-padding: 5rem 0;
	}
	.top {
		position: sticky;
		inset: 0 auto auto;
		z-index: 10;
		background: var(--bg);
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
	.purse {
		display: flex;
		gap: 1.5rem;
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
	details p:empty {
		display: none;
	}
	.bottom {
		display: none;
	}
	@media (max-width: 1000px) {
		.app {
			--bottom: 4.1rem;
		}
		main {
			padding-bottom: var(--bottom);
		}
		.bottom {
			position: fixed;
			inset: auto 0 0;
			z-index: 10;
			display: grid;
			grid-template-columns: repeat(5, minmax(0, 1fr));
			height: var(--bottom);
			border-top: 3px solid var(--fg);
			background: var(--bg);
			font-size: 0.8125rem;
			font-weight: 700;
			line-height: 1.25;
		}
		.bottom a {
			position: relative;
			display: grid;
			align-content: end;
			justify-items: center;
			gap: 0.15rem;
			padding-bottom: 0.4rem;
			text-decoration: none;
		}
		.bottom svg {
			width: 1.65rem;
		}
		.bottom [aria-current]:not(.lever),
		.lever[aria-current] span {
			background: var(--magenta);
			color: var(--ink);
		}
		.lever span {
			padding: 0 0.4rem;
		}
		.lever svg {
			position: absolute;
			bottom: 1.6rem;
			width: 3.6rem;
			color: var(--ink);
			filter: var(--sticker);
		}
		.top nav {
			display: none;
		}
		.purse {
			display: block;
			margin-left: auto;
			font-size: 0.875rem;
			line-height: 1.25;
			text-align: right;
		}
		.purse b {
			display: block;
		}
		.top {
			gap: 0.75rem;
			font-size: 1rem;
		}
		.top .mark {
			width: 4rem;
		}
		summary {
			max-width: 5.5rem;
		}
	}
	@media (max-width: 350px) {
		.top {
			gap: 0.5rem;
		}
		.top .mark {
			width: 3.4rem;
		}
		.top .bell {
			min-width: 2.25rem;
		}
		.purse {
			font-size: 0.8125rem;
		}
	}
</style>
