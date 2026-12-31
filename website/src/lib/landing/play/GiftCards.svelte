<script lang="ts">
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { hasLink, MAX_KINDS_PER_GIFT } from '@girae/database/reportRules';
	import { fill, plural, type Locale } from '@girae/i18n';
	import { debounced } from '#lib/debounced.svelte.ts';
	import { HTML_LANG, localized, type SiteTexts } from '#lib/i18n.ts';
	import { createPaginatedList } from '#lib/paginatedList.svelte.ts';
	import type { GiftPage } from '#lib/server/player/player.ts';
	import { telegramTrpc } from '#lib/trpc/telegramClient.ts';
	import Item from './market/Item.svelte';
	import { deals, news, type Thing } from './market/items.svelte';
	import Message from './Message.svelte';

	let { gift }: { gift: GiftPage } = $props();
	const locale = $derived(page.data.locale as Locale);
	const t = $derived((page.data.site as SiteTexts).player);
	const market = $derived((page.data.site as SiteTexts).market);
	const name = $derived(gift.name);
	const num = (n: number) => n.toLocaleString(HTML_LANG[locale]);
	const back = $derived(localized(`/beta/jogador/${gift.id}`, locale));

	const LISTS = ['wished', 'repeated', 'all'] as const;
	type Mine = Thing & { owned: number };
	// svelte-ignore state_referenced_locally
	let list = $state<(typeof LISTS)[number]>(gift.wished ? 'wished' : 'repeated');
	let query = $state('');
	const settled = debounced(() => query.trim());
	const cards = createPaginatedList<Mine, { rows: Mine[]; total: number }>((offset) => telegramTrpc.telegram.players.cards.query({ id: gift.id, list, query: settled.current || undefined, offset }), (c) => c.cardId!);
	$effect(() => {
		void [list, settled.current];
		void cards.reset();
	});
	const empty = $derived({ wished: fill(t.cards.noneWished, { name }), repeated: t.cards.noneRepeated, all: t.cards.none });

	type Chosen = Mine & { count: number };
	let chosen = $state<Chosen[]>([]);
	let text = $state('');
	let full = $state(false);
	const countOf = (c: Mine) => chosen.find((x) => x.cardId === c.cardId)?.count ?? 0;
	const setCount = (c: Mine, count: number) => {
		full = !countOf(c) && chosen.length >= MAX_KINDS_PER_GIFT;
		if (full) return;
		if (!count) chosen = chosen.filter((x) => x.cardId !== c.cardId);
		else if (countOf(c)) chosen = chosen.map((x) => (x.cardId === c.cardId ? { ...x, count } : x));
		else chosen = [...chosen, { ...c, count }];
	};
	const total = $derived(chosen.reduce((sum, c) => sum + c.count, 0));
	// the last ones picked, a copy at a time
	const fan = $derived(chosen.flatMap((c) => Array.from({ length: Math.min(c.count, 3) }, (_, i) => ({ ...c, key: `${c.cardId}-${i}` }))).slice(-3));
	const NAMED = 6;

	// on a phone the message is a screen of its own, and the phone's back button leaves it
	const writing = $derived(!!page.state.writing && chosen.length > 0);
	const write = () => void goto(page.url.href, { state: { writing: true }, shallow: true });

	const act = deals(() => t.failed);
	const send = (e: SubmitEvent) => {
		e.preventDefault();
		if (!total || hasLink(text)) return;
		void act.run(async () => {
			const answer = await telegramTrpc.telegram.players.gift.mutate({ id: gift.id, gift: { cards: chosen.map((c): [number, number] => [c.cardId!, c.count]) }, text });
			if (!answer) return { said: t.unsure };
			if (answer === 'unreachable') return { said: fill(t.unreachable, { name }) };
			if (answer === 'lacking') return { said: t.cards.lacking };
			const done = fill(plural(locale, t.cards.sent, total), { name, count: num(total) });
			return { said: answer === 'quiet' ? `${done} ${t.message.dropped}` : done, to: back };
		});
	};
</script>

<div class={{ page: true, writing }}>
	<section class="list">
		<a class="link" href={back}>{fill(t.cards.back, { name })}</a>
		<h1 class="title">{fill(t.cards.title, { name })}</h1>
		<p class="said" role="status">{full ? fill(t.cards.max, { max: MAX_KINDS_PER_GIFT }) : writing ? '' : news.said}</p>
		<input type="search" maxlength="100" placeholder={t.cards.search} aria-label={t.cards.search} bind:value={query} />
		<div class="kinds">{#each LISTS as l (l)}<button aria-pressed={l === list} onclick={() => (list = l)}>{fill(t.cards[l], { name })}</button>{/each}</div>
		<ul aria-busy={cards.loading}>
			{#each cards.items as card (card.cardId)}
				{const count = $derived(countOf(card))}
				<li class={{ chosen: count }}>
					<button class="choice" aria-pressed={count > 0} onclick={() => setCount(card, count ? 0 : 1)}><Item item={card} />{#if count}<em>{count}</em>{/if}<b>{card.name}</b></button>
					{#if count && card.owned > 1}
						<div class="count">
							<button onclick={() => setCount(card, count - 1)} disabled={count === 1} aria-label={fill(market.fewer, { name: card.name })}>−</button>
							<button onclick={() => setCount(card, count + 1)} disabled={count >= card.owned} aria-label={fill(market.extra, { name: card.name })}>+</button>
						</div>
					{/if}
				</li>
			{/each}
		</ul>
		{#if cards.error}<p role="alert">{t.failed}</p>
		{:else if !cards.loading && !cards.items.length}<p>{settled.current ? fill(market.noneFound, { query: settled.current }) : empty[list]}</p>
		{:else if cards.hasMore}<button class="link" onclick={cards.loadMore} disabled={cards.loading}>{market.more}</button>{/if}
	</section>

	<form onsubmit={send}>
		<div class="phone">
			<button class="link" type="button" onclick={() => history.back()}>{t.cards.toCards}</button>
			<h2 class="title">{fill(t.cards.title, { name })}</h2>
		</div>
		<div class="inside">
			{#if total}
				<div class="bundle">{#each fan as c (c.key)}<Item item={c} />{/each}</div>
				<p class="names">{#each chosen.slice(0, NAMED) as c, i (c.cardId)}{i ? ', ' : ''}<b>{c.name}</b>{c.count > 1 ? ` ${num(c.count)}x` : ''}{/each}{chosen.length > NAMED ? '…' : ''}</p>
				<div class="send">
					{#if writing && news.said}<p role="alert">{news.said}</p>{/if}
					<Message bind:text {name} writing={gift.writing} />
					<button class="btn" disabled={!total || hasLink(text) || act.busy}>{fill(plural(locale, t.cards.send, total), { count: num(total) })}</button>
				</div>
			{:else}
				<p class="names">{t.cards.pick}</p>
			{/if}
		</div>
	</form>

	{#if total}<div class="bar">
		{#each chosen.slice(-2) as c (c.cardId)}<Item item={c} />{/each}
		<b>{fill(plural(locale, t.cards.count, total), { count: num(total) })}</b>
		<button class="btn" onclick={write}>{t.cards.next}</button>
	</div>{/if}
</div>

<style>
	.page {
		display: grid;
		grid-template-columns: minmax(0, 1fr) 27rem;
		align-items: start;
		margin-right: max(0px, calc(var(--gut) - 4rem));
	}
	.list {
		padding: 1.8rem 2.6rem 3rem var(--gut);
	}
	.list > .link {
		display: inline-block;
		max-width: 100%;
		overflow: hidden;
		line-height: 2.75rem;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.title {
		margin-bottom: 1.3rem;
		font-size: 3rem;
		overflow-wrap: anywhere;
	}
	.said {
		margin-bottom: 1rem;
		font-weight: 800;
	}
	.said:empty {
		display: none;
	}
	.kinds {
		display: flex;
		gap: 1.6rem;
		margin: 0.7rem 0 1.1rem;
		overflow-x: auto;
		scrollbar-width: none;
		white-space: nowrap;
	}
	.kinds button {
		flex: none;
		max-width: 15rem;
		overflow: hidden;
		min-height: 2.75rem;
		text-overflow: ellipsis;
		font-weight: 700;
		font-size: 1.1rem;
	}
	.kinds [aria-pressed='true'] {
		box-shadow: inset 0 -4px 0 0 var(--magenta);
	}
	ul {
		display: grid;
		grid-template-columns: repeat(4, minmax(0, 1fr));
		gap: 1.4rem 1.2rem;
		margin: 0 0 1rem;
		padding: 0;
		list-style: none;
	}
	.choice {
		position: relative;
		display: block;
		width: 100%;
		text-align: left;
	}
	.choice b {
		display: block;
		margin-top: 0.4rem;
		font-weight: 800;
		line-height: 1.15;
		overflow-wrap: anywhere;
	}
	.chosen .choice > :global(.item) {
		outline: 5px solid var(--magenta);
		border-radius: 0.7rem;
	}
	em {
		position: absolute;
		top: -0.6rem;
		right: -0.6rem;
		display: grid;
		place-items: center;
		min-width: 2.3rem;
		height: 2.3rem;
		padding: 0 0.4rem;
		border: 3px solid var(--ink);
		border-radius: 1.15rem;
		background: var(--magenta);
		color: var(--ink);
		font: 900 1.2rem 'Girae Text', Arial, sans-serif;
	}
	.count {
		display: flex;
		gap: 0.5rem;
		margin-top: 0.5rem;
	}
	.count button {
		flex: 1;
		max-width: 4rem;
		min-height: 2.75rem;
		border: 3px solid var(--fg);
		border-radius: 0.5rem;
		font-weight: 900;
		font-size: 1.3rem;
		line-height: 1;
	}
	.count button:disabled {
		opacity: 0.4;
	}
	form {
		position: sticky;
		top: var(--bar);
		height: var(--room);
		min-height: 34rem;
		background: #ff94dc;
		color: var(--ink);
	}
	.phone {
		display: none;
	}
	.inside {
		display: flex;
		flex-direction: column;
		gap: 0.9rem;
		height: 100%;
		padding: 1.6rem 2rem 2rem;
	}
	.bundle {
		display: flex;
		align-items: center;
		justify-content: center;
		min-height: 17rem;
	}
	.bundle > :global(.item) {
		flex: none;
		width: 10.5rem;
	}
	.bundle > :global(.item + .item) {
		margin-left: -5rem;
	}
	.bundle > :global(.item:nth-child(1):not(:last-child)) {
		rotate: -7deg;
	}
	.bundle > :global(.item:last-child:not(:first-child)) {
		rotate: 5deg;
	}
	.names {
		max-width: none;
		font-size: 1.1rem;
		font-weight: 600;
		text-align: center;
		overflow-wrap: anywhere;
	}
	.names b {
		font-weight: 800;
	}
	.send {
		display: grid;
		gap: 0.9rem;
		margin-top: auto;
		--writing: 6rem;
	}
	.send .btn {
		justify-content: center;
	}
	.send .btn:disabled {
		opacity: 0.55;
	}
	.bar {
		display: none;
	}
	@media (max-width: 1100px) {
		.page {
			grid-template-columns: minmax(0, 1fr) 22rem;
		}
		ul {
			grid-template-columns: repeat(3, minmax(0, 1fr));
		}
	}
	@media (max-width: 820px) {
		.page {
			grid-template-columns: minmax(0, 1fr);
			margin: 0;
		}
		.list {
			padding: 0.7rem var(--gut) 1.5rem;
		}
		.title {
			margin-bottom: 0.8rem;
			font-size: 1.75rem;
		}
		.kinds {
			gap: 1.1rem;
		}
		.kinds button {
			font-size: 1rem;
		}
		ul {
			gap: 1.1rem 0.9rem;
		}
		form {
			display: none;
			position: static;
			grid-template-rows: auto 1fr;
			height: auto;
			min-height: var(--room);
		}
		.writing form {
			display: grid;
		}
		.writing :is(.list, .bar) {
			display: none;
		}
		.phone {
			display: block;
			padding: 0.7rem var(--gut) 0.2rem;
			border-bottom: 4px solid var(--ink);
			background: var(--bg);
			color: var(--fg);
		}
		.inside {
			padding: 1rem var(--gut) 1.4rem;
		}
		.bundle {
			min-height: 12.5rem;
		}
		.bundle > :global(.item) {
			width: 7.6rem;
		}
		.bundle > :global(.item + .item) {
			margin-left: -3.4rem;
		}
		.send {
			--writing: 4rem;
		}
		.bar {
			position: sticky;
			bottom: var(--bottom);
			z-index: 2;
			display: flex;
			align-items: center;
			gap: 0.4rem;
			padding: 0.8rem var(--gut) 1.1rem;
			border-top: 4px solid var(--ink);
			background: #ff94dc;
			color: var(--ink);
			font-size: 1.2rem;
		}
		.bar > :global(.item) {
			width: 2.4rem;
		}
		.bar > :global(.item *) {
			border-width: 2px;
			border-radius: 0.3rem;
		}
		.bar b {
			margin-left: 0.5rem;
			font-weight: 800;
		}
		.bar .btn {
			margin-left: auto;
		}
	}
</style>
