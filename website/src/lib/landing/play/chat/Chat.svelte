<script lang="ts">
	import { untrack } from 'svelte';
	import { page } from '$app/state';
	import { fill, plural, type Locale } from '@girae/i18n';
	import { localized, type SiteTexts } from '#lib/i18n.ts';
	import type { ChatPage } from '#lib/server/player/chat.ts';
	import { telegramTrpc } from '#lib/trpc/telegramClient.ts';
	import Face from '../Face.svelte';
	import { hueOf, nameOf, thumbOf } from '../keys';
	import { news } from '../live.svelte';
	import Room from './Room.svelte';
	import { whenOf } from './when';

	let { shown }: { shown: ChatPage } = $props();
	const locale = $derived(page.data.locale as Locale);
	const t = $derived((page.data.site as SiteTexts).chat);
	const to = (path = '') => localized(`/beta/bate-papo${path}`, locale);

	// what the page came with, until something newer is asked for
	let asking = $derived(shown.asking);
	let talks = $derived(shown.talks);
	const onlyAsking = $derived(page.url.searchParams.has('pedidos') && asking.total > 0);
	const list = $derived(onlyAsking ? asking : talks);
	const { conversations } = telegramTrpc.telegram.chat;
	async function refresh() {
		const found = await Promise.all([conversations.query({ asking: true }), conversations.query({ asking: false })]).catch(() => null);
		if (found) [asking, talks] = found;
	}
	const more = async () => {
		const next = await conversations.query({ asking: onlyAsking, offset: list.rows.length }).catch(() => null);
		if (!next) return;
		const seen = new Set(list.rows.map((c) => c.id));
		const all = { total: next.rows.length ? next.total : list.rows.length, rows: [...list.rows, ...next.rows.filter((c) => !seen.has(c.id))] };
		if (onlyAsking) asking = all;
		else talks = all;
	};
	let first = true;
	$effect(() => {
		void news.now?.chats;
		if (!first) void untrack(refresh);
		first = false;
	});

	const asked = $derived(new Intl.ListFormat(locale).format(asking.rows.slice(0, 2).map((c) => nameOf(c.other))));
	const colors = (hue: number | null) => (hue === null ? ['#f4ede6', '#120e16'] : [hueOf(hue)[0], hueOf(hue)[2]]);
	const room = $derived(shown.rooms.find((r) => r.id === shown.openId));
	const last = (c: (typeof list)['rows'][number]) => {
		const text = c.text || (c.cards === 1 ? '1 card' : `${c.cards} cards`);
		return c.mine ? fill(t.you, { text }) : text;
	};

	let strip = $state<HTMLElement>();
	$effect(() => {
		void shown.openId;
		strip?.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest', inline: 'center' });
	});
</script>

<div class={['chat', { inside: shown.openId }]}>
	<aside>
		<h1 class="title">{t.title}</h1>
		{#if shown.rooms.length}
			<nav aria-label={t.rooms} bind:this={strip}>
				{#each shown.rooms as r (r.id)}
					{const [bg, on] = $derived(colors(r.hue))}
					<a href={to(`/${r.id}`)} aria-current={r.id === shown.openId ? 'page' : undefined} style:--c={bg} style:--k={on}>
						{#if r.art}<img src={thumbOf(r.art)} alt="" loading="lazy" draggable="false" />{:else}<span></span>{/if}
						<b>{r.name ?? t.everyone}</b>
					</a>
				{/each}
			</nav>
		{/if}
		<div class="talks">
			{#if onlyAsking}<a class="ask" href={to()}><b>{t.back}</b></a>
			{:else if asking.total}<a class="ask" href={to('?pedidos')}><b>{fill(plural(locale, t.requests, asking.total), { count: asking.total })}</b><span>{asked}</span></a>{/if}
			<ul>
				{#each list.rows as c (c.id)}
					<li><a href={to(`/${c.id}${onlyAsking ? '?pedidos' : ''}`)} aria-current={c.id === shown.openId ? 'page' : undefined}>
						<Face name={nameOf(c.other)} face={c.other.face} />
						<span class="who"><b>{nameOf(c.other)}</b><span>{last(c)}</span></span>
						<span class="when"><time datetime={c.at}>{whenOf(c.at, locale, t)}</time>{#if c.unread && c.id !== shown.openId}<i><span aria-hidden="true">{c.unread > 99 ? '99+' : c.unread}</span><span class="sr">{fill(plural(locale, t.fresh, c.unread), { count: c.unread })}</span></i>{/if}</span>
					</a></li>
				{/each}
			</ul>
			{#if !list.rows.length && !asking.total}<p>{t.none}</p>{/if}
			{#if list.rows.length < list.total}<button class="link" onclick={more}>{t.more}</button>{/if}
		</div>
	</aside>
	<section>
		{#if shown.room && shown.openId}
			{#key shown.openId}
				<Room id={shown.openId} me={shown.me} trades={shown.trades} start={shown.room} name={room ? (room.name ?? t.everyone) : undefined} categoryId={room?.categoryId ?? undefined} colors={colors(room?.hue ?? null)} onchange={refresh} />
			{/key}
		{:else}
			<p class="empty">{shown.openId ? t.gone : t.pick}{#if shown.openId}{' '}<a href={to()}>{t.back}</a>{/if}</p>
		{/if}
	</section>
</div>

<style>
	.chat {
		display: grid;
		grid-template: minmax(0, 1fr) / 23rem minmax(0, 1fr);
		height: var(--room);
		overflow: hidden;
		font-size: 1.0625rem;
	}
	aside {
		display: flex;
		flex-direction: column;
		min-width: 0;
		min-height: 0;
		border-right: 3px solid var(--fg);
	}
	.title {
		padding: 1.1rem 1.5rem 0.7rem;
		font-size: 2.3rem;
	}
	nav {
		display: flex;
		flex: none;
		gap: 0.6rem;
		overflow-x: auto;
		padding: 0.3rem 1.5rem 1.1rem;
		scroll-padding: 1.5rem;
		scrollbar-width: none;
	}
	nav a {
		display: grid;
		grid-template-rows: auto 1fr;
		flex: none;
		width: 5.9rem;
		overflow: hidden;
		border: 3px solid var(--fg);
		border-radius: 0.45rem;
		background: var(--c);
		color: var(--k);
		text-decoration: none;
	}
	nav [aria-current] {
		outline: 4px solid var(--c);
	}
	nav :is(img, span) {
		display: block;
		width: 100%;
		aspect-ratio: 1;
		object-fit: cover;
		object-position: 50% 15%;
	}
	nav b {
		display: grid;
		align-content: center;
		min-height: 2.6rem;
		padding: 0.35rem 0.35rem 0.4rem;
		font-weight: 900;
		font-size: 0.85rem;
		line-height: 1.05;
		overflow-wrap: anywhere;
	}
	.talks {
		flex: 1;
		min-height: 0;
		overflow-y: auto;
	}
	.talks > * {
		border-top: 1px solid color-mix(in srgb, var(--fg) 25%, transparent);
	}
	.ask {
		display: grid;
		align-content: center;
		min-height: 2.9rem;
		padding: 0.7rem 1.5rem;
		text-decoration: none;
	}
	.ask b {
		font-weight: 900;
		font-size: 1.1rem;
		text-decoration: underline;
		text-underline-offset: 0.2em;
	}
	.ask span {
		overflow: hidden;
		white-space: nowrap;
		text-overflow: ellipsis;
	}
	ul {
		padding: 0;
		list-style: none;
	}
	li + li {
		border-top: 1px solid color-mix(in srgb, var(--fg) 25%, transparent);
	}
	li a {
		--face: 3rem;
		display: flex;
		align-items: center;
		gap: 0.9rem;
		padding: 0.85rem 1.5rem;
		text-decoration: none;
	}
	li a:hover b {
		text-decoration: underline;
	}
	li [aria-current] {
		--fg: #120e16;
		background: #ff94dc;
		color: var(--ink);
	}
	.who {
		display: grid;
		flex: 1;
		min-width: 0;
	}
	.who > * {
		overflow: hidden;
		line-height: 1.4;
		white-space: nowrap;
		text-overflow: ellipsis;
	}
	.who b {
		font-weight: 900;
		font-size: 1.2rem;
	}
	.when {
		display: grid;
		justify-items: end;
		gap: 0.2rem;
		font-size: 0.9375rem;
	}
	i {
		min-width: 1.5rem;
		padding: 0.05rem 0.4rem;
		border-radius: 1rem;
		background: var(--magenta);
		color: var(--ink);
		font-style: normal;
		font-weight: 900;
		text-align: center;
	}
	.talks p,
	.talks > .link {
		padding: 1rem 1.5rem;
	}
	section {
		position: relative;
		min-width: 0;
		min-height: 0;
	}
	.empty {
		display: grid;
		place-content: center;
		justify-items: center;
		height: 100%;
		max-width: none;
		padding: 1.25rem;
		font-weight: 700;
		text-align: center;
	}
	@media (max-width: 1000px) {
		.chat {
			grid-template-columns: 18rem minmax(0, 1fr);
		}
	}
	@media (max-width: 820px) {
		.chat {
			grid-template-columns: minmax(0, 1fr);
		}
		aside {
			border: 0;
		}
		.inside aside,
		.chat:not(.inside) section {
			display: none;
		}
		.title,
		nav,
		.ask,
		li a {
			padding-inline: 1.25rem;
		}
	}
</style>
