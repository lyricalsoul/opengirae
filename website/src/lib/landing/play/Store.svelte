<script lang="ts">
	import { onMount, tick, untrack } from 'svelte';
	import { page } from '$app/state';
	import { fill, type Locale } from '@girae/i18n';
	import { HTML_LANG, localized, type SiteTexts } from '#lib/i18n.ts';
	import type { StorePage } from '#lib/server/player/store.ts';
	import { telegramTrpc } from '#lib/trpc/telegramClient.ts';
	import { changes } from './act.svelte';
	import Card from '../Card.svelte';
	import { HUES, thumbOf } from './keys';
	import Picture from './Picture.svelte';
	import mark from '../art/mark.svg?url';

	let { store, coins }: { store: StorePage; coins: number } = $props();
	const locale = $derived(page.data.locale as Locale);
	const t = $derived((page.data.site as SiteTexts).store);
	const num = (n: number) => n.toLocaleString(HTML_LANG[locale]);
	// only in the browser: the server doesn't know the player's time zone
	let here = $state(false);
	onMount(() => { here = true; });
	const time = (at: number) => (here ? new Date(at).toLocaleTimeString(HTML_LANG[locale], { timeStyle: 'short' }) : '…');
	const colors = (place: number) => {
		const [bg, on, small] = HUES[place]!;
		return `--cat:${bg};--on:${on};--small:${small}`;
	};

	const next = $derived(store.packs[store.next]);
	// the same ones until the page is left, not others after each purchase
	const hand = untrack(() => store.hand);
	const perDay = $derived(store.packs.reduce((sum, p) => sum + p.giros, 0));
	const act = changes(() => t.failed);
	const refusal = (reason: keyof typeof t.refusals) => t.refusals[reason];

	type Legendary = StorePage['legendaries'][number];
	// what the dialog asks about: a card, or the pack on sale when it opened
	let asked = $state<Legendary | { pack: number; giros: number; price: number }>();
	let dialog = $state<HTMLDialogElement>();
	const ask = async (what: typeof asked) => {
		asked = what;
		// what it asks has to be there first, or the focus goes to the whole box
		await tick();
		dialog?.showModal();
	};
	const buy = (e: SubmitEvent) => {
		e.preventDefault();
		dialog?.close();
		const what = asked;
		if (!what) return;
		void act.run(async () => {
			if ('pack' in what) {
				const result = await telegramTrpc.telegram.store.buyGiroTier.mutate({ tierIndex: what.pack });
				return result.ok ? fill(t.packs.done, { count: num(result.giros) }) : refusal(result.reason);
			}
			const result = await telegramTrpc.telegram.storefront.buy.mutate(what.square ? { entryId: what.id } : { cardId: what.id });
			return result.ok ? fill(t.done, { name: what.name }) : refusal(result.reason);
		});
	};
</script>

<div class="top-line">
	<h1 class="title">{t.title}</h1>
	<p role="status">{act.said}</p>
	{#if store.prestige !== null}<a class="link" href={localized('/beta/loja/prestigio', locale)}>{fill(t.prestige, { count: num(store.prestige) })}</a>{/if}
</div>

<div class="shop">
	<section class="packs" style={colors(0)}>
		<div class="about">
			<h2 class="title">{t.packs.title}</h2>
			<p>{next ? fill(t.packs.rule, { count: num(perDay) }) : fill(t.packs.soldOut, { time: time(store.packsResetAt) })}</p>
			{#if next}
				<div class="offer">
					<button class="btn" disabled={act.busy} onclick={() => ask({ pack: store.next, ...next })}>{fill(t.packs.buy, { count: num(next.giros) })}</button>
					<b>{fill(t.price, { price: num(next.price) })}</b>
				</div>
			{/if}
		</div>
		<!-- only phones show the other packs of the day -->
		<ol>
			{#each store.packs as pack, i (i)}
				<li class={{ now: i === store.next }}>
					{#if i < store.next}<s>{num(pack.giros)}</s><span class="sr">{t.packs.bought}</span>{:else}<b>{num(pack.giros)}</b>{num(pack.price)}{/if}
				</li>
			{/each}
		</ol>
		<div class={{ hand: true, over: !next }} aria-hidden="true">
			{#each hand as src, n (n)}<Card id={n} src={thumbOf(src)} />{/each}
			<div class="foil">
				<img src={mark} alt="" />
				{#if next}<b>{num(next.giros)}</b>{t.packs.unit}{/if}
			</div>
		</div>
	</section>

	<section class="legendaries" style={colors(1)}>
		<div class="about">
			<h2 class="title">{t.legendaries.title}</h2>
			<p>{store.legendaries[0] ? fill(t.legendaries.rule, { price: num(store.legendaries[0].price), time: time(store.legendariesResetAt) }) : t.legendaries.none}</p>
		</div>
		<ul>
			{#each store.legendaries as card (`${card.square}${card.id}`)}
				<li class={{ square: card.square, bought: card.bought }}>
					<button onclick={() => ask(card)} disabled={act.busy}><Picture id={card.id} name={card.name} src={card.imageUrl} square={card.square} rarity={card.rarity} small label /></button>
				</li>
			{/each}
		</ul>
	</section>

	{#each store.sections as { section, total, pictures }, i (section)}
		<a class="part" style={colors(i + 2)} href={localized(`/beta/loja/${section}`, locale)}>
			<span class="about">
				<span class="title">{t.sections[section].title}</span>
				<span>{fill(t.sections[section].about, { count: num(total) })}</span>
			</span>
			<span class={{ some: true, stickers: section === 'stickers' }} aria-hidden="true">{#each pictures as src (src)}<img {src} alt="" loading="lazy" />{/each}</span>
		</a>
	{/each}
</div>

<dialog bind:this={dialog} aria-labelledby="ask">
	{#if asked}
		{const bought = $derived('name' in asked && asked.bought)}
		<form onsubmit={buy}>
			{#if 'name' in asked}<div class={{ shown: true, square: asked.square }}><Picture id={asked.id} name={asked.name} src={asked.imageUrl} square={asked.square} rarity={asked.rarity} /></div>{/if}
			<h2 id="ask">{'name' in asked ? (bought ? asked.name : fill(t.ask, { name: asked.name })) : fill(t.packs.ask, { count: num(asked.giros) })}</h2>
			{#if 'name' in asked && asked.from}<p>{asked.from}</p>{/if}
			{#if bought}<p>{fill(t.legendaries.bought, { time: time(store.legendariesResetAt) })}</p>
			{:else}
				<p><b>{fill(t.price, { price: num(asked.price) })}</b></p>
				{#if coins < asked.price}<p>{fill(t.missing, { coins: num(asked.price - coins) })}</p>{/if}
			{/if}
			<div class="row">
				{#if bought || coins < asked.price}<button class="btn" type="button" onclick={() => dialog?.close()}>{t.close}</button>
				{:else}
					<button class="btn pink">{t.buy}</button>
					<button class="link" type="button" onclick={() => dialog?.close()}>{t.cancel}</button>
				{/if}
			</div>
		</form>
	{/if}
</dialog>

<style>
	.top-line {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0 2rem;
		padding: 0.9rem var(--gut) 0.8rem;
	}
	.top-line p {
		max-width: none;
		font-weight: 700;
	}
	.top-line .link {
		margin-left: auto;
		display: inline-flex;
		align-items: center;
	}
	.shop {
		display: grid;
		grid-template-columns: repeat(3, minmax(0, 1fr));
		gap: 3px;
		padding: 3px 0;
		background: var(--ink);
	}
	section,
	.part {
		display: block;
		padding: 1.4rem 1.6rem 1.7rem;
		overflow: hidden;
		background: var(--cat);
		color: var(--small);
		text-decoration: none;
		/* the frame and the outline around it are made for white pages */
		--sticker: none;
	}
	.shop .title {
		display: block;
		color: var(--on);
		font-size: 2.3rem;
		line-height: 1.15;
	}
	.about > :nth-child(2) {
		display: block;
		font-weight: 600;
		font-size: 1.0625rem;
	}
	.part:hover .title {
		text-decoration: underline;
		text-decoration-thickness: 0.1em;
	}
	.part:focus-visible {
		outline-color: var(--on);
		outline-offset: -8px;
	}
	ul,
	ol {
		padding: 0;
		list-style: none;
	}
	:is(ul, .some) > :nth-child(odd) {
		rotate: -3deg;
	}
	:is(ul, .some) > :nth-child(even) {
		rotate: 2.5deg;
	}

	/* on a computer the cards have the big place, though the packs come first in the page */
	.legendaries {
		grid-area: 1 / 1 / auto / span 2;
		padding-left: var(--gut);
	}
	.packs {
		grid-area: 1 / 3;
	}
	.shop > :nth-child(3) {
		padding-left: var(--gut);
	}
	ul {
		display: grid;
		grid-template-columns: repeat(6, minmax(0, 1fr));
		gap: 0.8rem 0.35rem;
		margin-top: 1.2rem;
	}
	ul button {
		display: block;
		width: 100%;
		transition: translate 0.2s ease-out;
	}
	ul button:hover {
		translate: 0 -0.35rem;
	}
	ul .bought {
		opacity: 0.45;
	}

	.packs {
		display: flex;
		flex-direction: column;
		container-type: inline-size;
	}
	.offer {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.6rem 1rem;
		margin-top: 1rem;
		font-size: 1.25rem;
	}
	ol {
		display: none;
	}
	/* a pack and cards that don't fit whole. everything is measured in --u, which follows the width of the block */
	.hand {
		--u: min(4.2cqw, 1.3rem);
		position: relative;
		flex: 1;
		min-height: calc(14.6 * var(--u));
		margin: 0.8rem -1.6rem -1.7rem;
	}
	.hand > :global(*) {
		position: absolute;
	}
	.hand > :global(.card) {
		width: calc(8.2 * var(--u));
	}
	/* white until the picture arrives */
	.hand :global(.photo) {
		background: #fff;
	}
	.hand > :global(.card:nth-child(1)) {
		left: -4%;
		bottom: calc(-2.2 * var(--u));
		rotate: -24deg;
	}
	.hand > :global(.card:nth-child(2)) {
		left: 13%;
		bottom: calc(0.2 * var(--u));
		rotate: -13deg;
	}
	.hand > :global(.card:nth-child(3)) {
		left: 30%;
		bottom: calc(1.7 * var(--u));
		rotate: -3deg;
	}
	.hand > :global(.card:nth-child(4)) {
		left: 46%;
		bottom: calc(2.9 * var(--u));
		rotate: 6deg;
	}
	.foil {
		right: calc(-0.6 * var(--u));
		bottom: calc(-2.6 * var(--u));
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		width: calc(11.4 * var(--u));
		height: calc(15.6 * var(--u));
		border: 4px solid var(--ink);
		background:
			linear-gradient(var(--ink), var(--ink)) 0 calc(1.1 * var(--u)) / 100% 4px no-repeat,
			repeating-linear-gradient(90deg, #0000 0 6px, #120e1640 6px 9px) 0 0 / 100% calc(1.1 * var(--u)) no-repeat,
			linear-gradient(100deg, #0000 18%, #ffffff70 19% 27%, #0000 28% 33%, #ffffff70 34% 37%, #0000 38%),
			var(--yellow);
		font-weight: 800;
		font-size: calc(1.2 * var(--u));
		line-height: 1.2;
		rotate: 12deg;
	}
	.foil img {
		width: 76%;
		rotate: -6deg;
	}
	.foil b {
		font: italic 900 calc(5 * var(--u)) / 1 'Girae Title', 'Girae Text', Arial, sans-serif;
	}
	.over {
		opacity: 0.45;
	}

	.some {
		display: flex;
		align-items: center;
		height: 8.2rem;
		margin-top: 0.9rem;
	}
	.some img {
		flex: none;
		width: 11.5rem;
		aspect-ratio: 16 / 10;
		margin-right: -3.4rem;
		border: 4px solid var(--ink);
		border-radius: 0.7rem;
		background: #fff;
		object-fit: cover;
	}
	.some.stickers img {
		width: 6.6rem;
		aspect-ratio: 1;
		margin-right: 0;
		border: 0;
		background: none;
		object-fit: contain;
	}

	dialog p {
		margin-top: 0.4rem;
	}
	.shown {
		width: 11rem;
		margin: 0 auto 1.2rem;
	}

	@media (max-width: 1000px) {
		.some.stickers img {
			width: 5.4rem;
		}
	}
	@media (max-width: 820px) {
		.top-line p {
			order: 1;
			width: 100%;
		}
		.shop {
			grid-template-columns: minmax(0, 1fr);
		}
		.shop > :is(section, a) {
			grid-area: auto;
			padding: 1rem var(--gut) 1.3rem;
		}
		.shop .title {
			font-size: 1.9rem;
		}
		.offer {
			margin-top: 0.7rem;
		}
		ol {
			display: flex;
			justify-content: space-between;
			margin-top: 1rem;
			padding-top: 0.6rem;
			border-top: 3px solid var(--ink);
		}
		.packs li {
			display: grid;
			justify-items: center;
			align-content: start;
			font-weight: 600;
			font-size: 0.875rem;
		}
		.packs li :is(b, s) {
			font: italic 900 1.5rem/1.2 'Girae Title', 'Girae Text', Arial, sans-serif;
		}
		.packs s {
			opacity: 0.5;
		}
		.now b {
			color: var(--yellow);
			-webkit-text-stroke: 5px var(--ink);
			paint-order: stroke fill;
		}
		.hand {
			--u: min(3.2cqw, 1.1rem);
			margin: 0.8rem calc(-1 * var(--gut)) -1.3rem;
		}
		/* these can be bought here, so the ones out of sight have to be reachable */
		ul {
			display: flex;
			align-items: center;
			gap: 0;
			margin: 0.2rem calc(-1 * var(--gut)) -0.6rem;
			padding: 0.6rem var(--gut);
			overflow-x: auto;
			scrollbar-width: none;
		}
		ul li {
			flex: none;
			width: 6.5rem;
		}
		ul .square {
			width: 7rem;
		}
		.some {
			height: auto;
			padding-top: 0.8rem;
			margin: 0;
		}
		.some img {
			width: 11.2rem;
			margin-right: -0.3rem;
		}
		.some.stickers img {
			width: 6.2rem;
			margin-right: 0.6rem;
		}
	}
	@media (prefers-reduced-motion: reduce) {
		ul button {
			transition: none;
		}
	}
</style>
