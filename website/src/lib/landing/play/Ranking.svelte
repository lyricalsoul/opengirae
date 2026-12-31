<script lang="ts">
	import { page } from '$app/state';
	import { fill, plural, type Locale } from '@girae/i18n';
	import { HTML_LANG, localized, type SiteTexts } from '#lib/i18n.ts';
	import type { RankingPage } from '#lib/server/player/ranking.ts';
	import Face from './Face.svelte';
	import Pages from './Pages.svelte';

	let { ranking }: { ranking: RankingPage } = $props();
	const locale = $derived(page.data.locale as Locale);
	const t = $derived((page.data.site as SiteTexts).ranking);
	const num = (n: number) => n.toLocaleString(HTML_LANG[locale]);
	type Row = RankingPage['rows'][number];
	const { rank, mine } = $derived(ranking);
	const value = (n: number) => (rank === 'maior' ? `${num(n)}x` : num(n));
	const place = (n: number) => fill(t.place, { place: num(n) });
	const address = (to: typeof rank, at = 1) => localized(`/beta/ranking?${new URLSearchParams({ ...(to !== 'cards' && { de: to }), ...(at > 1 && { pagina: String(at) }) })}`, locale).replace(/\?$/, '');
	// on a phone the open tab can be past the edge
	const showCurrent = (nav: HTMLElement) => {
		void document.fonts.ready.then(() => {
			const here = nav.querySelector<HTMLElement>('[aria-current]');
			if (here) nav.scrollLeft = here.offsetLeft - (nav.clientWidth - here.offsetWidth) / 2;
		});
	};
	const isFirst = $derived(ranking.page === 1);
	const top = $derived(isFirst ? ranking.rows.slice(0, 3) : []);
	const rest = $derived(isFirst ? ranking.rows.slice(3) : ranking.rows);
	const playerAt = (r: Row) => (r.isMe ? localized('/beta/perfil', locale) : r.id ? localized(`/beta/jogador/${r.id}`, locale) : undefined);
</script>

{#snippet who(r: Row, card?: string)}
	<svelte:element this={playerAt(r) ? 'a' : 'span'} class="who" href={playerAt(r)}><Face name={r.name} face={r.face} /><span class="names"><b>{r.name}</b>{#if card}<small>{card}</small>{/if}</span></svelte:element>
{/snippet}

<div class="head">
	<h1 class="title">{t.title}</h1>
	<nav aria-label={t.title} {@attach showCurrent}>{#each ranking.ranks as r (r)}<a href={address(r)} aria-current={r === rank ? 'page' : undefined}>{t.tabs[r]}</a>{/each}</nav>
</div>
<div class={['lists', { alone: !top.length || !rest.length }]}>
	{#if top.length}
		<ol class="podium">
			{#each top as r (r.place)}
				<li class="p{r.place}">{@render who(r)}<div><i>{r.place}</i>{#if r.card}<small>{r.card}</small>{/if}<span>{value(r.value)}</span></div></li>
			{/each}
		</ol>
	{/if}
	{#if rest.length}
		<div>
			<ol class="rest" start={rest[0]!.place}>
				{#each rest as r (r.place)}
					<li class={{ me: r.isMe }}><b class="place">{place(r.place)}</b>{@render who(r, r.card)}<span class="value">{value(r.value)}</span></li>
				{/each}
			</ol>
		</div>
	{:else if !top.length}
		<p>{t.none}</p>
	{/if}
</div>
<div class="pages"><Pages of={ranking} /></div>
<div class="mine">
	{#if mine}
		<b class="place">{place(mine.place)}</b>
		<span>{fill(plural(locale, t.mine[rank], mine.value), { count: num(mine.value) })}</span>
		{#if mine.page !== ranking.page}<a class="btn" href={address(rank, mine.page)}>{t.seeMine}</a>{/if}
	{:else}<span>{t.notThere}</span>{/if}
</div>

<style>
	.head {
		padding: 2.4rem var(--gut) 0;
		border-bottom: 3px solid var(--fg);
	}
	nav {
		display: flex;
		gap: 1.9rem;
		margin-top: 1.4rem;
		overflow-x: auto;
		scrollbar-width: none;
		white-space: nowrap;
	}
	nav a {
		padding: 0.6rem 0;
		border-bottom: 5px solid transparent;
		font-weight: 800;
		font-size: 1.25rem;
		text-decoration: none;
	}
	nav a:hover {
		text-decoration: underline;
	}
	nav [aria-current] {
		border-color: var(--magenta);
	}
	ol {
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.lists {
		display: grid;
		grid-template-columns: 1.15fr 1fr;
		align-items: end;
		gap: 4rem;
		padding: 2.2rem var(--gut) 1.5rem;
	}
	.alone {
		grid-template-columns: minmax(0, 60rem);
		justify-content: center;
	}
	.who {
		text-decoration: none;
		overflow-wrap: anywhere;
	}
	a.who:hover b {
		text-decoration: underline;
	}
	.podium {
		display: grid;
		grid-template-columns: repeat(3, minmax(0, 1fr));
		align-items: end;
	}
	.podium li {
		grid-row: 1;
		text-align: center;
	}
	.p1 {
		grid-column: 2;
	}
	.p2 {
		grid-column: 1;
	}
	.p3 {
		grid-column: 3;
	}
	.podium .who {
		overflow: hidden;
		display: grid;
		justify-items: center;
		gap: 0.3rem;
		padding: 0 0.3rem;
		font-weight: 900;
		font-size: 1.6rem;
		line-height: 1.15;
		--face: 6.5rem;
	}
	.podium .p1 .who {
		--face: 9rem;
	}
	.podium div {
		display: flex;
		flex-direction: column;
		align-items: center;
		margin-top: 0.7rem;
		padding: 0.6rem 0.3rem 1rem;
		color: var(--ink);
	}
	.podium i {
		margin-bottom: auto;
		font: italic 900 6rem/1 'Girae Title', 'Girae Text', Arial, sans-serif;
	}
	.podium div span {
		font-weight: 900;
		font-size: 1.4rem;
	}
	.podium small {
		overflow: hidden;
		max-width: 100%;
		font-weight: 700;
		font-size: 1rem;
		line-height: 1.2;
		overflow-wrap: anywhere;
	}
	.p1 div {
		min-height: 19rem;
		background: #ffc530;
	}
	.p2 div {
		min-height: 13.5rem;
		background: #33e6da;
	}
	.p3 div {
		min-height: 10.5rem;
		background: #ff94dc;
	}
	.p1 i {
		font-size: 9rem;
	}
	.rest li {
		display: flex;
		align-items: center;
		gap: 1rem;
		padding: 0.55rem 0;
		font-weight: 600;
		font-size: 1.3rem;
	}
	.rest li + li {
		border-top: 2px solid color-mix(in srgb, var(--fg) 25%, transparent);
	}
	.rest .who {
		display: flex;
		flex: 1;
		align-items: center;
		gap: 1rem;
		min-width: 0;
		line-height: 1.15;
	}
	.rest .place {
		min-width: 2.6rem;
	}
	.rest .names {
		min-width: 0;
	}
	.rest small {
		display: block;
		font-size: 1rem;
		line-height: 1.2;
		overflow-wrap: anywhere;
	}
	.rest .value {
		font-weight: 800;
	}
	.me {
		margin-inline: -0.8rem;
		padding-inline: 0.8rem !important;
		background: var(--yellow);
		color: var(--ink);
	}
	.pages {
		padding: 0 var(--gut) 2rem;
	}
	.mine {
		position: sticky;
		bottom: var(--bottom);
		z-index: 3;
		display: flex;
		align-items: center;
		gap: 1.4rem;
		min-height: 5rem;
		padding: 0.7rem var(--gut);
		border-top: 4px solid var(--ink);
		background: #ffc530;
		color: var(--ink);
		font-weight: 800;
		font-size: 1.35rem;
	}
	.mine .place {
		font: italic 900 2.2rem 'Girae Title', 'Girae Text', Arial, sans-serif;
	}
	.mine .btn {
		margin-left: auto;
	}
	@media (max-width: 820px) {
		.head {
			padding-top: 1.3rem;
		}
		nav {
			gap: 1.3rem;
			margin: 0.7rem calc(-1 * var(--gut)) 0;
			padding: 0 var(--gut);
		}
		nav a {
			font-size: 1.1rem;
		}
		.lists {
			grid-template-columns: minmax(0, 1fr);
			gap: 1rem;
			padding-top: 1.2rem;
		}
		.podium .who {
			font-size: 1.2rem;
			--face: 4.4rem;
		}
		.podium .p1 .who {
			--face: 5.6rem;
		}
		.p1 div {
			min-height: 9.5rem;
		}
		.p2 div {
			min-height: 7rem;
		}
		.p3 div {
			min-height: 5.8rem;
		}
		.podium i {
			font-size: 3.4rem;
		}
		.podium .p1 i {
			font-size: 5rem;
		}
		.podium div span {
			font-size: 1.05rem;
		}
		.podium small {
			font-size: 0.875rem;
		}
		.rest li {
			gap: 0.7rem;
			font-size: 1.1rem;
		}
		.mine {
			gap: 0.8rem;
			min-height: 4.4rem;
			/* the lever of the bar below stands over it */
			padding-bottom: 1.1rem;
			font-size: 1.05rem;
		}
		.mine .place {
			font-size: 1.7rem;
		}
		/* the whole bar is the button */
		.mine .btn {
			position: absolute;
			inset: 0;
			border: 0;
			background: none;
			font-size: 0;
		}
	}
	@media (max-width: 350px) {
		.podium .who {
			font-size: 1rem;
		}
		.podium div span {
			font-size: 0.9375rem;
		}
	}
</style>
