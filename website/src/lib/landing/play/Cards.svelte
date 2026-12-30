<script lang="ts">
	import { page } from '$app/state';
	import { goto } from '$app/navigation';
	import { fill, plural, type Locale } from '@girae/i18n';
	import { HTML_LANG, localized, type SiteTexts } from '$lib/i18n';
	import type { CardsPage } from '$lib/server/player/shelf';
	import Collections from './Collections.svelte';
	import Pages from './Pages.svelte';
	import { thumbOf } from './keys';
	import Tiles from './Tiles.svelte';

	let { shelf }: { shelf: CardsPage } = $props();
	const locale = $derived(page.data.locale as Locale);
	const t = $derived((page.data.site as SiteTexts).cards);
	const num = (n: number) => n.toLocaleString(HTML_LANG[locale]);
	const VIEWS = ['desejos', 'pastas', 'repetidos'] as const;

	// svelte-ignore state_referenced_locally
	let typed = $state(shelf.query ?? '');
	// going back changes the address, and the box follows it
	$effect(() => { typed = shelf.query ?? ''; });

	// on a phone these rows scroll sideways, so the chosen one is brought into sight
	const showChosen = (row: HTMLElement) => {
		void page.url.href;
		const chosen = row.querySelector<HTMLElement>('[aria-current]');
		if (chosen) row.scrollLeft = chosen.offsetLeft - row.offsetLeft - (row.clientWidth - chosen.offsetWidth) / 2;
	};

	// what stays the same when one thing changes. a page number never does
	function to(change: Partial<Record<'ver' | 'categoria' | 'q' | 'completas' | 'ordem', string | undefined>>) {
		const all = { ver: shelf.view, categoria: shelf.category, q: shelf.query, completas: shelf.done ? '1' : undefined, ordem: shelf.sort === shelf.sorts[0] ? undefined : shelf.sort, ...change };
		const params = new URLSearchParams(Object.entries(all).filter((e): e is [string, string] => !!e[1]));
		return localized('/beta/cards', locale) + (params.size ? `?${params}` : '');
	}
	const search = (e: SubmitEvent) => {
		e.preventDefault();
		void goto(to({ q: typed.trim() || undefined, completas: undefined, ver: shelf.view === 'pastas' ? undefined : shelf.view }), { keepFocus: true });
	};
	const empty = $derived(
		shelf.query ? fill(t.none.search, { query: shelf.query }) : shelf.view ? t.none[shelf.view] : shelf.done ? t.none.completas : t.none.incompletas
	);
</script>

<section class="head">
	<h1>{fill(plural(locale, t.count, shelf.count), { count: num(shelf.count) })}</h1>
	<div class="views" {@attach showChosen}>
		<a href={to({ ver: undefined, q: undefined, completas: undefined })} aria-current={!shelf.view && !shelf.query && !shelf.done ? 'true' : undefined}>{t.collections}</a>
		<a href={to({ ver: undefined, q: undefined, completas: '1' })} aria-current={shelf.done ? 'true' : undefined}>{t.complete}</a>
		{#each VIEWS as v (v)}<a href={to({ ver: v, q: undefined, completas: undefined, categoria: v === 'pastas' ? undefined : shelf.category })} aria-current={shelf.view === v ? 'true' : undefined}>{t.views[v]}</a>{/each}
	</div>
	<!-- works before the scripts load, as a normal form -->
	<form role="search" action={localized('/beta/cards', locale)} onsubmit={search}>
		{#if shelf.category}<input type="hidden" name="categoria" value={shelf.category} />{/if}
		<input class="box" type="search" name="q" maxlength="100" placeholder={t.searchIn} aria-label={t.searchIn} enterkeyhint="search" bind:value={typed} />
	</form>
</section>

{#if shelf.show !== 'folders'}
	<div class="bar">
		<nav class="cats" {@attach showChosen} aria-label={t.categories}>
			<a href={to({ categoria: undefined })} aria-current={shelf.category ? undefined : 'true'}>{t.all}</a>
			{#each shelf.categories as c (c.key)}<a href={to({ categoria: c.key })} aria-current={shelf.category === c.key ? 'true' : undefined}>{c.name}</a>{/each}
		</nav>
		{#if shelf.sorts.length}
			<label>{t.sortBy}
				<select value={shelf.sort} onchange={(e) => goto(to({ ordem: e.currentTarget.value === shelf.sorts[0] ? undefined : e.currentTarget.value }), { keepFocus: true, noScroll: true })}>
					{#each shelf.sorts as s (s)}<option value={s}>{t.sorts[s]}</option>{/each}
				</select>
			</label>
		{/if}
	</div>
{/if}

{#if shelf.show === 'folders'}
	{#if shelf.folders.length}
		<ul class="folders">
			{#each shelf.folders as f (f.id)}
				<li><a href={localized(`/beta/cards/pasta/${f.id}`, locale)}>
					<span class="covers">{#each f.covers as cover, i (i)}<img src={thumbOf(cover)} alt="" loading="lazy" />{/each}</span>
					<b>{f.name}</b>{num(f.count)}
				</a></li>
			{/each}
		</ul>
	{:else}<p class="none">{t.none.pastas}</p>{/if}
{:else if shelf.show === 'collections'}
	{#if shelf.collections.rows.length}
		<Collections collections={shelf.collections.rows} />
		<Pages of={shelf.collections} />
	{:else}<p class="none">{empty}</p>{/if}
{:else}
	{#if shelf.collections.length}<Collections collections={shelf.collections} />{/if}
	{#if shelf.items.rows.length}
		<div class="tiles"><Tiles items={shelf.items.rows} /></div>
		<Pages of={shelf.items} />
	{:else if !shelf.collections.length && !shelf.albums.length}<p class="none">{empty}</p>{/if}
	{#if shelf.albums.length}
		<div class="tiles">
			<h2><a href={to({ categoria: 'discoteca' })}>{t.discoteca}</a></h2>
			<Tiles items={shelf.albums} />
		</div>
	{/if}
{/if}

<style>
	.head {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.25rem 1.9rem;
		padding: 1.3rem var(--gut) 0.6rem;
	}
	h1 {
		font-size: 2.6rem;
	}
	.views {
		display: flex;
		flex-wrap: wrap;
		gap: 0 1.4rem;
	}
	a {
		font-weight: 700;
	}
	:is(.views, .cats) a {
		display: inline-flex;
		align-items: center;
		min-height: 2.75rem;
		white-space: nowrap;
	}
	.views [aria-current] {
		text-decoration: none;
	}
	form {
		margin-left: auto;
		width: min(100%, 21rem);
	}
	.box {
		margin: 0;
		border-radius: 0.7rem;
	}
	.box::placeholder {
		color: var(--fg);
		opacity: 0.7;
	}
	.bar {
		display: flex;
		align-items: center;
		gap: 0 2rem;
		padding-bottom: 0.6rem;
	}
	.bar label {
		display: flex;
		flex: none;
		align-items: center;
		gap: 0.7rem;
		margin: 0 var(--gut) 0 0;
		white-space: nowrap;
	}
	.bar select {
		width: auto;
		min-height: 2.75rem;
		margin: 0;
	}
	.cats {
		display: flex;
		flex: 1;
		gap: 0.25rem;
		min-width: 0;
		padding: 0 calc(var(--gut) - 0.75rem);
		overflow-x: auto;
		scrollbar-width: none;
	}
	.cats a {
		flex: none;
		padding: 0 0.75rem;
		text-decoration: none;
	}
	.cats a:hover {
		text-decoration: underline;
	}
	.cats [aria-current] {
		background: var(--fg);
		color: var(--bg);
	}
	.none {
		max-width: none;
		padding: 3rem var(--gut) 5rem;
		font-weight: 700;
		font-size: 1.5rem;
	}
	.tiles {
		padding: 1.5rem var(--gut) 1rem;
	}
	h2 {
		margin-bottom: 1rem;
	}
	.folders {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(15rem, 1fr));
		gap: 2.5rem 2rem;
		padding: 1.5rem var(--gut) 4rem;
		list-style: none;
	}
	.folders a {
		display: block;
		font-weight: 500;
		text-decoration: none;
	}
	.folders a:hover b {
		text-decoration: underline;
	}
	.folders b {
		display: block;
		margin-top: 0.7rem;
		font-size: 1.3rem;
		line-height: 1.15;
		overflow-wrap: anywhere;
	}
	.covers {
		display: flex;
		gap: 0.4rem;
		height: 7.6rem;
		padding: 0.6rem;
		overflow: hidden;
		border: 3px solid var(--fg);
		border-radius: 0.7rem;
	}
	.covers img {
		width: auto;
		max-width: 33%;
		height: 100%;
		object-fit: cover;
		border-radius: 0.3rem;
	}
	@media (max-width: 820px) {
		h1 {
			font-size: 2.1rem;
		}
		.views {
			flex-wrap: nowrap;
			gap: 0 1.1rem;
			width: calc(100% + var(--gut));
			margin-right: calc(-1 * var(--gut));
			padding-right: var(--gut);
			overflow-x: auto;
			scrollbar-width: none;
		}
		form {
			width: 100%;
			margin: 0.2rem 0 0.3rem;
		}
		.bar {
			display: block;
		}
		.bar label {
			margin: 0.5rem var(--gut) 0;
		}
		.bar select {
			flex: 1;
			min-width: 0;
		}
		.folders {
			grid-template-columns: repeat(2, minmax(0, 1fr));
			gap: 1.5rem 1rem;
		}
		.covers {
			height: 5.6rem;
		}
	}
</style>
