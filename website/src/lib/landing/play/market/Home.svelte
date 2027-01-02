<script lang="ts">
	import { page } from '$app/state';
	import { fill, plural, type Locale } from '@girae/i18n';
	import { HTML_LANG, localized, type SiteTexts } from '#lib/i18n.ts';
	import type { View } from '#lib/server/player/market.ts';
	import Pages from '../Pages.svelte';
	import Item from './Item.svelte';
	import { addressOf, namesOf, rowKey, type Thing } from './items.svelte';
	import Pair from './Pair.svelte';

	let { shown, waiting }: { shown: View<'home'> | View<'search'> | View<'holders'>; waiting: number } = $props();
	const locale = $derived(page.data.locale as Locale);
	const t = $derived((page.data.site as SiteTexts).market);
	const num = (n: number) => n.toLocaleString(HTML_LANG[locale]);
	const to = (path: string) => localized(`/beta/mercado${path}`, locale);

	type Preview = { items: (Thing & { count: number })[]; total: number | null };
	// one thing has a name, and more than one is a number
	const isOne = ({ items, total }: Preview) => (total ?? items.length) === 1 && items.length === 1;
	const by = (give: Preview, name: string) => (isOne(give) ? fill(t.forItem, { item: namesOf(give.items, t.and), name }) : fill(t.forOneOf, { count: num(give.total ?? give.items.length), name }));
</script>

{#if shown.view === 'home'}
	{const older = $derived(page.url.searchParams.has('antes'))}
	{#if waiting && !older}
		<div class="waiting">
			<b>{fill(plural(locale, t.waiting, waiting), { count: num(waiting) })}</b>
			{#each shown.waiting as offer (offer.id)}<Pair give={offer.to[0]} get={offer.from[0]} />{/each}
			<a class="btn" href={to('/propostas')}>{t.answer}</a>
		</div>
	{/if}
	{#if !older}
		<section>
			<h2>{t.wished}</h2>
			{#if shown.wished.rows.length}
				<ul class="wide-grid">
					{#each shown.wished.rows as item (rowKey(item))}
						<li>
							<a href={to(`?anuncio=${item.from.listingId}&quer=${addressOf(item)}`)}>
								<Item {item} />
								<b>{item.name}</b>
								<span class="for">{#if isOne(item.from.give)}<Item item={item.from.give.items[0]!} />{/if}<span>{by(item.from.give, item.from.name)}</span></span>
							</a>
						</li>
					{/each}
				</ul>
				<Pages of={shown.wished} />
			{:else}
				<p>{t.nobodyHas}</p>
			{/if}
		</section>
	{/if}
	{#if shown.others.rows.length || older}
		<section>
			<h2>{t.wantYours}</h2>
			<ul class="wide-grid">
				{#each shown.others.rows as listing (listing.listingId)}
					{const wanted = $derived(listing.give.items[0])}
					{#if wanted}
						<li>
							<a href={to(`?anuncio=${listing.listingId}`)}>
								<Item item={wanted} />
								<b>{isOne(listing.give) ? wanted.name : fill(t.andMore, { item: wanted.name, count: num(listing.give.total! - 1) })}</b>
								<span class="for">{#if isOne(listing.receive)}<Item item={listing.receive.items[0]!} />{/if}<span>{isOne(listing.receive) ? fill(t.toPlayer, { name: listing.name, item: listing.receive.items[0]!.name }) : fill(t.toPlayerOneOf, { name: listing.name, count: num(listing.receive.total ?? listing.receive.items.length) })}</span></span>
							</a>
						</li>
					{/if}
				{/each}
			</ul>
			{#if shown.others.next}<a class="link" href={to(`?antes=${shown.others.next}`)}>{t.more}</a>{/if}
		</section>
	{/if}
{:else if shown.view === 'search'}
	<section>
		{#if shown.rows.length}
			<ul class="wide-grid">
				{#each shown.rows as item (rowKey(item))}<li><a href={to(`?quer=${addressOf(item)}`)}><Item {item} /><b>{item.name}</b></a></li>{/each}
			</ul>
			<Pages of={shown} />
		{:else}
			<p>{fill(t.noneFound, { query: shown.query })}</p>
		{/if}
	</section>
{:else}
	{const key = $derived(addressOf(shown.item))}
	<section class="holders">
		<Item item={shown.item} />
		<div>
			<h2>{shown.item.name}</h2>
			<p>{shown.rows.length ? t.whoHas : t.nobodyTrading}</p>
			<ul>
				{#each shown.rows as holder (holder.userId)}
					<li><a href={to(`?${holder.listingId ? `anuncio=${holder.listingId}` : `jogador=${holder.userId}`}&quer=${key}`)}><b>{holder.name}</b>{holder.listingId ? t.hasListing : t.onTheirList}</a></li>
				{/each}
			</ul>
			<Pages of={shown} />
			<a class="btn" href={to(`/anunciar?quer=${key}`)}>{t.announceIt}</a>
		</div>
	</section>
{/if}

<style>
	section {
		padding: 2.2rem var(--gut) 1rem;
	}
	h2 {
		margin-bottom: 1.3rem;
	}
	ul {
		padding: 0;
		list-style: none;
	}
	.waiting {
		display: flex;
		align-items: center;
		gap: 1.6rem;
		padding: 1rem var(--gut);
		background: var(--yellow);
		color: var(--ink);
	}
	.waiting b {
		font-weight: 800;
		font-size: 1.25rem;
		line-height: 1.2;
	}
	.waiting .btn {
		min-height: 2.9rem;
		margin-left: auto;
		font-size: 1.1rem;
	}
	.wide-grid {
		display: grid;
		grid-template-columns: repeat(5, minmax(0, 1fr));
		gap: 2rem 1.6rem;
	}
	.wide-grid a {
		display: block;
		text-decoration: none;
	}
	.wide-grid a:hover > :global(.item) {
		rotate: -2deg;
	}
	.wide-grid b {
		display: block;
		margin-top: 0.7rem;
		font-weight: 800;
		font-size: 1.25rem;
		line-height: 1.15;
		overflow-wrap: anywhere;
	}
	.for {
		display: flex;
		align-items: center;
		gap: 0.7rem;
		margin-top: 0.55rem;
		font-weight: 600;
		font-size: 1.05rem;
		line-height: 1.25;
		overflow-wrap: anywhere;
	}
	.for > :global(.item) {
		width: 3.3rem;
		flex: none;
	}
	/* only the card on offer bursts */
	.for :global(.burst) {
		display: none;
	}
	.holders {
		display: grid;
		grid-template-columns: 14rem minmax(0, 1fr);
		gap: 2.5rem;
		align-items: start;
	}
	.holders h2 {
		margin-bottom: 0.4rem;
	}
	.holders ul {
		margin: 1rem 0 1.5rem;
	}
	.holders li a {
		display: flex;
		flex-wrap: wrap;
		gap: 0 1rem;
		max-width: 34rem;
		padding: 0.7rem 0;
		text-decoration: none;
	}
	.holders li b {
		flex: 1;
		overflow-wrap: anywhere;
	}
	.holders li a:hover b {
		text-decoration: underline;
	}
	@media (max-width: 1100px) {
		.wide-grid {
			grid-template-columns: repeat(4, minmax(0, 1fr));
		}
	}
	@media (max-width: 820px) {
		section {
			padding: 1.5rem var(--gut) 0.5rem;
		}
		.wide-grid {
			grid-template-columns: 1fr 1fr;
			gap: 1.6rem 1rem;
		}
		.wide-grid b {
			font-size: 1.1rem;
		}
		.for {
			gap: 0.55rem;
			font-size: 0.9375rem;
		}
		.for > :global(.item) {
			width: 2.7rem;
		}
		.waiting {
			gap: 0.6rem 1rem;
			padding: 0.8rem var(--gut);
		}
		.waiting b {
			flex: 1;
			font-size: 1.1rem;
		}
		.waiting > :global(.pair) {
			display: none;
		}
		.waiting .btn {
			min-height: 2.75rem;
			padding: 0 1rem;
			font-size: 1rem;
		}
		.holders {
			grid-template-columns: 6.5rem minmax(0, 1fr);
			gap: 1.2rem;
		}
		.holders li a {
			display: block;
		}
		.holders li b {
			display: block;
		}
		.holders .btn {
			min-height: 2.9rem;
			padding: 0 0.9rem;
			font-size: 1rem;
			line-height: 1.2;
		}
	}
</style>
