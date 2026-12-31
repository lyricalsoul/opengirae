<script lang="ts">
	import { page } from '$app/state';
	import { timeLeft } from '@girae/database/auctionRules';
	import { fill, type Locale } from '@girae/i18n';
	import { createClock } from '#lib/clock.svelte.ts';
	import { HTML_LANG, localized, type SiteTexts } from '#lib/i18n.ts';
	import type { View } from '#lib/server/player/market.ts';
	import Pages from '../Pages.svelte';
	import Desk from './Desk.svelte';
	import Item from './Item.svelte';
	import Lines from './Lines.svelte';
	import Lot from './Lot.svelte';

	let { shown, coins }: { shown: View<'auctions'>; coins: number } = $props();
	const locale = $derived(page.data.locale as Locale);
	const site = $derived(page.data.site as SiteTexts);
	const t = $derived(site.market.auctions);
	const num = (n: number) => n.toLocaleString(HTML_LANG[locale]);

	const base = $derived(localized('/beta/mercado/leiloes', locale));
	const to = (id?: number) => {
		const query = new URLSearchParams(page.url.search);
		query.delete('leilao');
		if (id) query.set('leilao', String(id));
		return query.size ? `${base}?${query}` : base;
	};
	const title = $derived(shown.show === 'meus' ? t.mine : shown.show === 'lances' ? t.bids : t.active);
	const clock = createClock();
	type Row = (typeof shown.rows)[number];
	const thing = (row: Row) => ({ ...row, entryId: null });
	const time = (row: Row) => {
		const ms = row.expiresAt.getTime() - clock.now;
		return row.status !== 'active' ? t.status[row.status] : ms > 0 ? timeLeft(ms) : t.ending;
	};
</script>

{#snippet empty()}<p>{shown.query ? t.noneFound : shown.show === 'meus' ? t.noneMine : shown.show ? t.noBids : t.none}</p>{/snippet}

{#if shown.asked}
	<Desk open back={{ href: to(), text: title }}>
		{#snippet list()}
			<h2><a href={to()}>{title}</a></h2>
			<Lines rows={shown.rows} open={shown.open?.id} href={(row) => to(row.id)}>
				{#snippet line(row)}<span class="small"><Item item={thing(row)} /></span><span><b>{row.name}</b>{fill(t.coins, { count: num(row.price) })}, {time(row)}</span>{/snippet}
			</Lines>
			<Pages of={shown} />
		{/snippet}
		{#snippet panel()}
			{#if shown.open}{#key shown.open.id}<Lot lot={shown.open} {coins} now={clock.now} />{/key}{:else}<p class="gone">{t.notFound}</p>{/if}
		{/snippet}
	</Desk>
{:else}
	<div class="ways">
		{#each [['lances', t.bids], ['meus', t.mine]] as const as [show, text] (show)}
			<a class="link" href={shown.show === show ? base : `${base}?ver=${show}`} aria-current={shown.show === show ? 'page' : undefined}>{text}</a>
		{/each}
	</div>
	<section>
		<h2>{title}</h2>
		{#if shown.rows.length}
			<ul>
				{#each shown.rows as row (row.id)}
					<li>
						<a href={to(row.id)}>
							<Item item={thing(row)} />
							<b>{row.name}</b>
							<span class="price"><span>{fill(t.coins, { count: num(row.price) })}</span><span>{time(row)}</span></span>
							{#if row.standing}<span class={['standing', row.standing]}>{t[row.standing]}</span>{/if}
						</a>
					</li>
				{/each}
			</ul>
			<Pages of={shown} />
		{:else}{@render empty()}{/if}
	</section>
{/if}

<style>
	.ways {
		display: flex;
		gap: 1.6rem;
		padding: 1.2rem var(--gut) 0;
	}
	.ways a {
		display: flex;
		align-items: center;
	}
	.ways a[aria-current] {
		text-decoration-color: var(--magenta);
		text-decoration-thickness: 4px;
	}
	section {
		padding: 0.8rem var(--gut) 1rem;
	}
	section h2 {
		margin-bottom: 1.3rem;
	}
	h2 a {
		font-size: 1.3rem;
		text-decoration: none;
	}
	ul {
		display: grid;
		grid-template-columns: repeat(5, minmax(0, 1fr));
		gap: 2rem 1.6rem;
		padding: 0;
		list-style: none;
	}
	li a {
		display: block;
		text-decoration: none;
	}
	li a:hover > :global(.item) {
		rotate: -2deg;
	}
	li b {
		display: block;
		margin-top: 0.7rem;
		font-weight: 800;
		font-size: 1.25rem;
		line-height: 1.15;
		overflow-wrap: anywhere;
	}
	.price {
		display: flex;
		flex-wrap: wrap;
		justify-content: space-between;
		gap: 0 0.5rem;
		margin-top: 0.35rem;
		font-weight: 700;
		font-size: 1.05rem;
	}
	.standing {
		display: inline-block;
		margin-top: 0.45rem;
		padding: 0.12rem 0.55rem;
		border-radius: 0.4rem;
		background: var(--yellow);
		color: var(--ink);
		font-weight: 800;
		font-size: 0.9375rem;
	}
	.outbid {
		background: var(--magenta);
	}
	.small {
		width: 2.9rem;
		flex: none;
	}
	.gone {
		padding: 2rem;
	}
	@media (max-width: 1100px) {
		ul {
			grid-template-columns: repeat(4, minmax(0, 1fr));
		}
	}
	@media (max-width: 820px) {
		ul {
			grid-template-columns: 1fr 1fr;
			gap: 1.6rem 1rem;
		}
		li b {
			font-size: 1.1rem;
		}
		.price {
			font-size: 0.9375rem;
		}
	}
</style>
