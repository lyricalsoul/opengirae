<script lang="ts">
	import { onMount, tick, untrack } from 'svelte';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import type { ChatMessage } from '@girae/database/chat';
	import { MAX_CHAT_TEXT } from '@girae/database/chatRules';
	import { hasLink, type ReportReason } from '@girae/database/reportRules';
	import { fill, plural, type Locale } from '@girae/i18n';
	import { HTML_LANG, localized, type SiteTexts } from '#lib/i18n.ts';
	import type { OpenRoom } from '#lib/server/player/chat.ts';
	import { telegramTrpc } from '#lib/trpc/telegramClient.ts';
	import Blocking from '../Blocking.svelte';
	import Face from '../Face.svelte';
	import { nameOf } from '../keys';
	import { enter, tell, type Heard } from '../live.svelte';
	import type { Chosen } from '../market/items.svelte';
	import Picture from '../Picture.svelte';
	import Reporting from '../Reporting.svelte';
	import PostTrade from './PostTrade.svelte';
	import TradePost from './TradePost.svelte';
	import { dayOf, timeOf } from './when';

	// `name`: of a public room. without it this is a conversation, and `start.about` says with whom
	let { id, me, trades, start, name, categoryId, colors, onchange }: {
		id: number; me: number; trades: boolean; start: OpenRoom; name?: string; categoryId?: number; colors: string[]; onchange: () => void;
	} = $props();
	const locale = $derived(page.data.locale as Locale);
	const site = $derived(page.data.site as SiteTexts);
	const t = $derived(site.chat);
	const to = (path: string) => localized(`/beta/${path}`, locale);
	const { chat } = telegramTrpc.telegram;

	const SHOWN = 300;
	const TYPING_AGAIN_MS = 3_000;
	// the service says when they stop. this is for when it can't
	const TYPING_LASTS_MS = 10_000;
	const OFFLINE_AFTER_MS = 4_000;

	// svelte-ignore state_referenced_locally
	let now = $state.raw(start);
	const messages = $derived(now.messages);
	const have = $derived(new Map(now.mine.map((c) => [c.cardId, c.count])));
	const other = $derived(now.about?.other);
	const title = $derived(name ?? (other ? nameOf(other) : ''));
	const set = (some: ChatMessage[], more = now.more) => (now = { ...now, messages: some, more });

	type Waiting = { ref: string; text: string; offers: Chosen[]; wants: Chosen[] };
	let waiting = $state.raw<Waiting[]>([]);
	let inside = false;
	let closed = $state(false);
	let offline = $state(false);
	let here = $state<number>();
	let said = $state('');
	let feed = $state<HTMLElement>();

	const seen = () => { if (other && !document.hidden) tell({ do: 'read' }); };
	const cardsOf = (some: Chosen[]) => some.map((c) => c.cardId!);
	const sendOut = ({ ref, text, offers, wants }: Waiting) => tell({ do: 'say', ref, text, offers: cardsOf(offers), wants: cardsOf(wants) });

	// what was missed. nothing is asked twice at the same time
	let asked = 0;
	async function sync() {
		const mine = ++asked;
		const last = messages.at(-1)?.id ?? 0;
		const page = await chat.messages.query({ room: id }).catch(() => undefined);
		if (page === undefined || mine !== asked) return;
		if (page === null) return void (closed = true);
		const [from, until] = [page.messages[0]?.id ?? 0, Math.max(last, page.messages.at(-1)?.id ?? 0)];
		const older = messages.filter((m) => m.id < from);
		// more was missed than one page has: what is above can be asked for again
		const hole = page.more && !messages.some((m) => m.id >= from);
		now = { ...page, more: hole || !older.length ? page.more : now.more, messages: [...(hole ? [] : older), ...page.messages, ...messages.filter((m) => m.id > until)] };
	}
	let loading = $state(false);
	async function older() {
		if (loading) return;
		loading = true;
		const page = await chat.messages.query({ room: id, before: messages[0]?.id }).catch(() => null);
		if (!page) {
			loading = false;
			return void (said = t.failed);
		}
		const known = new Set(messages.map((m) => m.id));
		now = { ...now, more: page.more, mine: [...now.mine, ...page.mine], messages: [...page.messages.filter((m) => !known.has(m.id)), ...messages] };
		await tick();
		loading = false;
	}
	// loads before the reader gets to the button, which stays there for when it fails
	const onnear = (button: Element) => {
		const near = new IntersectionObserver(([entry]) => { if (entry!.isIntersecting) void older(); }, { root: feed, rootMargin: '800px 0px 0px' });
		near.observe(button);
		return () => near.disconnect();
	};

	let typing = $state.raw<{ id: number; name: string; until: number }[]>([]);
	const stopped = (who: number) => (typing = typing.filter((p) => p.id !== who));

	let quiet: ReturnType<typeof setTimeout> | undefined;
	function hear(what: Heard) {
		if ('offline' in what) {
			inside = false;
			typing = [];
			quiet ??= setTimeout(() => (offline = true), OFFLINE_AFTER_MS);
		} else if ('room' in what) {
			if (what.room !== id) return;
			clearTimeout(quiet);
			quiet = undefined;
			offline = false;
			closed = !!what.closed;
			inside = !closed;
			if (closed) return;
			void sync();
			seen();
			// the same `ref`, so one that did arrive doesn't come twice
			waiting.forEach(sendOut);
		} else if (!inside) return;
		else if ('said' in what) hearMessage(what.said);
		else if ('gone' in what) set(messages.filter((m) => m.id !== what.gone));
		else if ('here' in what) here = what.here;
		else if ('stopped' in what) stopped(what.stopped);
		else if ('typing' in what) typing = [...typing.filter((p) => p.id !== what.typing.id), { id: what.typing.id, name: nameOf(what.typing), until: Date.now() + TYPING_LASTS_MS }];
		else if ('refused' in what) refused(what);
	}
	function hearMessage(m: ChatMessage) {
		if (m.room !== id) return;
		stopped(m.by.id);
		waiting = waiting.filter((w) => w.ref !== m.ref);
		if (!messages.some((x) => x.id === m.id)) {
			const all = [...messages, m].sort((a, b) => a.id - b.id);
			// a room left open all day, unless they are reading above
			const long = all.length > SHOWN && (feed?.scrollTop ?? 0) > -200;
			set(long ? all.slice(-SHOWN / 2) : all, long || now.more);
		}
		if (m.by.id !== me && m.wants.length) void sync();
		if (other) {
			seen();
			onchange();
		}
	}
	function refused({ refused: why, ref, wait = 0 }: Extract<Heard, { refused: unknown }>) {
		const back = waiting.find((w) => w.ref === ref);
		waiting = waiting.filter((w) => w.ref !== ref);
		if (back?.text && !text) {
			text = back.text;
			again = back;
		}
		clearTimeout(slow);
		if (why === 'slow') {
			const seconds = Math.max(1, Math.ceil(wait / 1000));
			said = fill(plural(locale, t.refused.slow, seconds), { count: seconds });
			slow = setTimeout(() => (said = ''), wait);
		} else said = why === 'waiting' ? fill(t.refused.waiting, { name: title }) : t.refused[why];
	}
	let slow: ReturnType<typeof setTimeout> | undefined;

	onMount(() => {
		const leave = enter(id, hear);
		quiet = setTimeout(() => (offline = true), OFFLINE_AFTER_MS);
		document.addEventListener('visibilitychange', seen);
		const clock = setInterval(() => { if (typing.some((p) => p.until < Date.now())) typing = typing.filter((p) => p.until >= Date.now()); }, 1000);
		return () => {
			leave();
			clearTimeout(quiet);
			clearTimeout(slow);
			clearInterval(clock);
			document.removeEventListener('visibilitychange', seen);
		};
	});

	let text = $state('');
	// what came back. sent again as it was, it's still the same message
	let again: Waiting | undefined;
	let box = $state<HTMLInputElement>();
	let toldTyping = 0;
	const type = () => {
		said = '';
		if (!text.trim()) {
			if (toldTyping) tell({ do: 'stopped' });
			toldTyping = 0;
		} else if (inside && Date.now() - toldTyping > TYPING_AGAIN_MS) {
			toldTyping = Date.now();
			tell({ do: 'typing' });
		}
	};
	function send(words: string, offers: Chosen[] = [], wants: Chosen[] = []) {
		const one = { ref: again?.text === words && !offers.length && !wants.length ? again.ref : crypto.randomUUID(), text: words, offers, wants };
		again = undefined;
		toldTyping = 0;
		waiting = [...waiting, one];
		if (inside) sendOut(one);
		void tick().then(() => feed?.scrollTo({ top: 0 }));
	}
	const submit = (e: SubmitEvent) => {
		e.preventDefault();
		const words = text.trim();
		if (!words) return;
		if (hasLink(words)) return void (said = t.refused.link);
		said = '';
		text = '';
		send(words);
		box?.focus();
	};
	let posting = $state(false);
	const post = (offers: Chosen[], wants: Chosen[]) => {
		posting = false;
		send('', offers, wants);
	};

	const typers = $derived.by(() => {
		const names = typing.map((p) => p.name);
		if (!names.length) return '';
		if (names.length === 1) return fill(t.typing.one, { name: names[0]! });
		return names.length === 2 ? fill(t.typing.two, { first: names[0]!, last: names[1]! }) : fill(t.typing.many, { count: names.length });
	});

	let busy = $state(false);
	async function run(work: () => Promise<string | void>) {
		if (busy) return;
		busy = true;
		try {
			said = (await work()) ?? '';
		} catch {
			said = t.failed;
		} finally {
			busy = false;
		}
	}
	const answer = (accept: boolean) => run(async () => {
		if (!(await chat.answer.mutate({ room: id, accept }))) return t.failed;
		if (!accept) return void (await goto(to('bate-papo'), { refreshAll: true }));
		await sync();
		onchange();
	});

	// the message whose menu is shown, or 0 for the one of the conversation
	let menu = $state<number>();
	const choose = (what: () => void) => {
		menu = undefined;
		what();
	};
	const showMenu = async (of: number) => {
		menu = menu === of ? undefined : of;
		await tick();
		document.getElementById('chat-menu')?.scrollIntoView({ block: 'nearest' });
	};
	type Person = ChatMessage['by'];
	const talk = (who: Person) => run(async () => {
		const room = await chat.open.mutate({ id: who.id });
		if (!room) return fill(t.cantTalk, { name: nameOf(who) });
		await goto(to(`bate-papo/${room}`));
	});

	let blocking = $state<Blocking>();
	let blocked = $state.raw<Person>();
	const startBlock = async (who: Person) => {
		blocked = who;
		await tick();
		blocking?.open();
	};
	const without = async (who: Person) => {
		if (other) return void (await goto(to('bate-papo'), { refreshAll: true }));
		set(messages.filter((m) => m.by.id !== who.id));
	};
	const block = () => run(async () => {
		if (!blocked) return;
		if (!(await chat.block.mutate({ room: id, id: blocked.id }))) return t.failed;
		await without(blocked);
	});
	let reporting = $state<Reporting>();
	let reported = $state.raw<ChatMessage>();
	const startReport = async (m: ChatMessage) => {
		reported = m;
		await tick();
		reporting?.open();
	};
	const report = (what: { reason: ReportReason; block: boolean }) => run(async () => {
		if (!reported) return;
		const result = await chat.report.mutate({ id: reported.id, ...what });
		if (result !== 'gone' && what.block) await without(reported.by);
		return site.notices.reporting[result];
	});

	const offer = $derived(now.offer);
	// asked again after a trade is answered somewhere else
	$effect(() => {
		void start;
		untrack(() => (now = { ...now, about: start.about, offer: start.offer }));
	});
	const theirLast = $derived(messages.findLast((m) => m.by.id !== me));
</script>

<svelte:window onclick={(e) => { if (menu !== undefined && !(e.target as Element).closest('.menu, .dots')) menu = undefined; }} onkeydown={(e) => { if (e.key === 'Escape') menu = undefined; }} />

{#snippet dots(of: number, label: string, big = false)}
	<button class={['dots', { btn: big }]} aria-label={label} aria-expanded={menu === of} onclick={() => showMenu(of)}><svg viewBox="0 0 24 6" aria-hidden="true"><circle cx="3" cy="3" r="2.6" /><circle cx="12" cy="3" r="2.6" /><circle cx="21" cy="3" r="2.6" /></svg></button>
{/snippet}
{#snippet options(who: Person, message?: ChatMessage)}
	<div class="menu" id="chat-menu">
		{#if !other}<button onclick={() => choose(() => talk(who))}>{fill(t.menu.talk, { name: nameOf(who) })}</button>{/if}
		<a href={to(`jogador/${who.id}`)}>{t.menu.profile}</a>
		<button onclick={() => choose(() => startBlock(who))}>{site.player.menu.block}</button>
		{#if message}<button class="red" onclick={() => choose(() => startReport(message))}>{t.menu.report}</button>{/if}
	</div>
{/snippet}
{#snippet content(m: Pick<ChatMessage, 'text' | 'offers' | 'wants'>, by: number | null)}
	{#if m.text}<p>{m.text}</p>{/if}
	{#if m.offers.length || m.wants.length}<TradePost offers={m.offers} wants={m.wants} {have} by={trades ? by : null} />{/if}
{/snippet}

<div class={['room', { talk: other }]} style:--c={colors[0]} style:--k={colors[1]}>
	<header>
		<a class="back" href={to(`bate-papo${page.url.searchParams.has('pedidos') ? '?pedidos' : ''}`)} aria-label={t.back}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 4l-8 8 8 8" /></svg></a>
		{#if other}<Face name={title} face={other.face} />{/if}
		<h2 class="title">{title}</h2>
		{#if other}
			{#if trades && !now.about?.asking}<a class="btn propose" href={to(`mercado?jogador=${other.id}`)}>{t.post.propose}</a>{/if}
			<div class="more">{@render dots(0, site.player.menu.more, true)}{#if menu === 0}{@render options(other)}{/if}</div>
		{:else if here}<span>{fill(plural(locale, t.here, here), { count: here.toLocaleString(HTML_LANG[locale]) })}</span>{/if}
	</header>
	{#if offer && other}
		<div class="deal">
			<span class="swapped">{#each offer.mine as c (c.cardId ?? -c.entryId!)}<Picture id={c.cardId ?? c.entryId!} name={c.name} src={c.imageUrl} square={c.entryId !== null} rarity={c.rarityName} small label />{/each}</span>
			<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8.5h15M15 4.5l4 4-4 4M20 16H5M9 12l-4 4 4 4" /></svg>
			<span class="swapped">{#each offer.theirs as c (c.cardId ?? -c.entryId!)}<Picture id={c.cardId ?? c.entryId!} name={c.name} src={c.imageUrl} square={c.entryId !== null} rarity={c.rarityName} small label />{/each}</span>
			<div><b>{t.offer.title}</b><span>{fill(offer.box === 'sent' ? t.offer.theirs : t.offer.mine, { name: title })}</span></div>
			<a href={to(`mercado/propostas?${offer.box === 'sent' ? 'caixa=enviadas&' : ''}proposta=${offer.id}`)}>{t.offer.see}</a>
		</div>
	{/if}
	<!-- upside down, so the browser itself keeps it at the end -->
	<div class="feed" bind:this={feed}>
		<!-- a screen reader says what is new, and not the older ones -->
		<ol role="log" aria-label={title} aria-live={loading ? 'off' : 'polite'}>
			{#if now.more}{#key messages[0]?.id}<li class="day"><button class="link" onclick={older} {@attach onnear}>{t.older}</button></li>{/key}{/if}
			{#each messages as m, i (m.id)}
				{const isMine = $derived(m.by.id === me)}
				{const day = $derived(dayOf(m.at, locale, t))}
				{const before = $derived(messages[i - 1])}
				{const isNewDay = $derived(!before || day !== dayOf(before.at, locale, t))}
				<!-- someone going on doesn't need their name again -->
				{const goesOn = $derived(!isNewDay && before?.by.id === m.by.id && Date.parse(m.at) - Date.parse(before.at) < 300_000)}
				{#if isNewDay}<li class="day">{day}</li>{/if}
				<li class={{ mine: isMine, goesOn: goesOn && !other, picked: menu === m.id }} title={timeOf(m.at, locale)}>
					{#if !other && !goesOn}<Face name={nameOf(m.by)} face={m.by.face} />{/if}
					<div class="words">
						{#if !other && !goesOn}<b>{nameOf(m.by)}</b>{/if}
						{@render content(m, isMine ? null : m.by.id)}
					</div>
					{#if !isMine}{@render dots(m.id, fill(t.menu.more, { name: nameOf(m.by) }))}{#if menu === m.id}{@render options(m.by, m)}{/if}{/if}
				</li>
			{:else}
				{#if name && !waiting.length}<li class="day">{t.emptyRoom}</li>{/if}
			{/each}
			{#each waiting as w (w.ref)}
				<li class="mine waiting"><div class="words">{@render content({ text: w.text, offers: w.offers.map((c) => ({ ...c, id: c.cardId! })), wants: w.wants.map((c) => ({ ...c, id: c.cardId! })) }, null)}</div></li>
			{/each}
		</ol>
	</div>
	<div class="end">
		<p class="typing">{#if offline}{t.offline}{:else if typers}<span class="dance" aria-hidden="true"><i></i><i></i><i></i></span>{typers}{/if}</p>
		<p class="said" role="status">{said}</p>
		{#if closed}<p class="over">{name ? t.closed : t.gone}</p>
		{:else if now.about?.asking && other}
			<div class="asks">
				<p><b>{fill(t.asks, { name: title })}</b> {fill(t.asksNote, { name: title })}</p>
				<div>
					<button class="btn pink" disabled={busy} onclick={() => answer(true)}>{t.accept}</button>
					<button class="btn" disabled={busy} onclick={() => answer(false)}>{t.decline}</button>
					{#if theirLast}<button class="link" onclick={() => startReport(theirLast)}>{site.notices.reporting.start}</button>{/if}
				</div>
			</div>
		{:else}
			<form onsubmit={submit}>
				{#if trades}
					{#if other}<button type="button" class="add" aria-label={t.post.title} title={t.post.title} onclick={() => (posting = true)}><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="5" width="10" height="15" rx="1.5" transform="rotate(-8 9 12)" /><path d="M19 8v8M15 12h8" /></svg></button>
					{:else}<button type="button" class="btn trade" onclick={() => (posting = true)}>{t.post.title}</button>{/if}
				{/if}
				<input bind:this={box} bind:value={text} oninput={type} maxlength={MAX_CHAT_TEXT} autocomplete="off" enterkeyhint="send" aria-label={fill(t.write, { name: title })} placeholder={fill(t.write, { name: title })} />
				<button class="btn" disabled={!text.trim()}>{t.send}</button>
			</form>
		{/if}
	</div>
	{#if posting}<PostTrade send={fill(other ? t.post.submitTo : t.post.submit, { name: title })} {categoryId} onpost={post} onclose={() => (posting = false)} />{/if}
</div>

<Blocking bind:this={blocking} name={blocked ? nameOf(blocked) : ''} onblock={block} />
<Reporting bind:this={reporting} name={reported ? nameOf(reported.by) : ''} text={reported?.text} onreport={report} />

<style>
	.room {
		--side: 1.75rem;
		position: relative;
		display: flex;
		flex-direction: column;
		height: 100%;
	}
	header {
		position: static;
		display: flex;
		flex: none;
		align-items: center;
		justify-content: start;
		gap: 0.9rem;
		min-height: 3.6rem;
		padding: 0.4rem var(--side);
		background: var(--c);
		color: var(--k);
		font-size: 1.0625rem;
	}
	.talk header {
		min-height: 5rem;
		border-bottom: 3px solid var(--fg);
		background: none;
		color: inherit;
	}
	h2 {
		flex: 1;
		min-width: 0;
		overflow: hidden;
		padding-right: 0.2em;
		font-size: 1.8rem;
		line-height: 1.3;
		white-space: nowrap;
		text-overflow: ellipsis;
	}
	header .btn {
		flex: none;
		width: auto;
		white-space: nowrap;
		min-height: 2.9rem;
		padding: 0 1.2rem;
		font-size: 1.1rem;
	}
	header > span {
		flex: none;
	}
	.back {
		display: none;
		place-items: center;
		width: 2.75rem;
		height: 2.75rem;
		margin-left: -0.75rem;
		color: inherit;
	}
	.back svg {
		width: 1.6rem;
		fill: none;
		stroke: currentColor;
		stroke-width: 4;
	}
	.more {
		position: relative;
	}
	.dots svg {
		width: 1.5rem;
		fill: currentColor;
	}
	.dots:not(.btn) {
		display: grid;
		flex: none;
		place-items: center;
		align-self: start;
		width: 2.75rem;
		height: 2.75rem;
		opacity: 0;
	}
	li:hover > .dots,
	.dots:focus-visible,
	.picked > .dots {
		opacity: 1;
	}
	@media (hover: none) {
		.dots:not(.btn) {
			opacity: 0.75;
		}
	}
	.menu {
		position: absolute;
		top: calc(100% - 0.4rem);
		right: var(--side);
		z-index: 3;
		display: grid;
		width: max-content;
		max-width: 18rem;
		overflow: hidden;
		border: 4px solid var(--ink);
		border-radius: 0.6rem;
		outline: 3px solid var(--fg);
		background: #fff;
		color: var(--ink);
	}
	.more .menu {
		top: calc(100% + 0.5rem);
		right: 0;
	}
	.menu > * {
		display: flex;
		align-items: center;
		min-height: 2.75rem;
		padding: 0.4rem 1.1rem;
		color: var(--ink);
		font-weight: 800;
		font-size: 1.0625rem;
		text-align: left;
		text-decoration: none;
		overflow-wrap: anywhere;
	}
	.menu > * + * {
		border-top: 2px solid var(--ink);
	}
	.menu > :hover {
		text-decoration: underline;
	}
	.menu > .red {
		color: #fff;
	}
	.deal {
		display: flex;
		flex: none;
		align-items: center;
		gap: 0.7rem;
		padding: 0.6rem var(--side);
		background: #33e6da;
		color: var(--ink);
	}
	/* `.cards` is a part of the home page */
	.swapped {
		display: flex;
		gap: 0.3rem;
	}
	.swapped > :global(*) {
		width: 2.7rem;
		font-size: 0.5rem;
	}
	.deal svg {
		flex: none;
		width: 1.8rem;
		fill: none;
		stroke: currentColor;
		stroke-width: 3;
	}
	.deal div:last-of-type {
		display: grid;
		flex: 1;
		min-width: 0;
		line-height: 1.3;
	}
	.deal b {
		font-weight: 900;
	}
	.deal div:last-of-type span {
		display: -webkit-box;
		overflow: hidden;
		-webkit-box-orient: vertical;
		-webkit-line-clamp: 2;
		line-clamp: 2;
	}
	.deal a {
		display: grid;
		place-items: center end;
		min-width: 2.75rem;
		min-height: 2.75rem;
		padding-left: 0.5rem;
		color: inherit;
		font-weight: 800;
	}
	.feed {
		display: flex;
		flex: 1;
		flex-direction: column-reverse;
		min-height: 0;
		overflow-y: auto;
		overscroll-behavior: contain;
	}
	ol {
		padding: 1rem 0 0.4rem;
		list-style: none;
	}
	li {
		--face: 3rem;
		position: relative;
		display: flex;
		gap: 0.9rem;
		padding: 0.5rem var(--side);
	}
	.picked,
	li:not(.day, .waiting):hover {
		background: color-mix(in srgb, var(--fg) 8%, transparent);
	}
	.talk li:hover {
		background: none;
	}
	.words {
		flex: 1;
		min-width: 0;
	}
	li b {
		display: block;
		font-weight: 900;
		font-size: 1.15rem;
		line-height: 1.3;
		overflow-wrap: anywhere;
	}
	li p {
		max-width: 44rem;
		font-size: 1.125rem;
		line-height: 1.4;
		overflow-wrap: anywhere;
	}
	.waiting {
		opacity: 0.6;
	}
	.goesOn {
		padding-block: 0.1rem;
	}
	.goesOn,
	.room:not(.talk) .waiting {
		padding-left: calc(var(--side) + 3.9rem);
	}
	.day {
		justify-content: center;
		font-weight: 700;
		font-size: 0.9375rem;
	}
	.talk li {
		padding-block: 0.28rem;
	}
	.talk .words {
		flex: 0 1 auto;
		max-width: min(75%, 34rem);
	}
	.talk .mine {
		justify-content: flex-end;
	}
	.talk .dots:not(.btn) {
		margin-left: -0.5rem;
	}
	.talk .menu {
		right: auto;
		left: var(--side);
	}
	.talk .more .menu {
		right: 0;
		left: auto;
	}
	.talk .words p {
		width: fit-content;
		padding: 0.6rem 1rem;
		border-radius: 0.9rem 0.9rem 0.9rem 0;
		background: #ff94dc;
		color: var(--ink);
		font-weight: 600;
	}
	.talk .mine p {
		margin-left: auto;
		border-radius: 0.9rem 0.9rem 0;
		background: var(--fg);
		color: var(--bg);
	}
	.end {
		flex: none;
	}
	.typing {
		display: flex;
		align-items: center;
		gap: 0.6rem;
		max-width: none;
		height: 1.9rem;
		overflow: hidden;
		padding: 0 var(--side) 0.3rem;
		font-weight: 700;
		font-size: 0.9375rem;
		white-space: nowrap;
	}
	.dance {
		display: flex;
		gap: 0.25rem;
	}
	.dance i {
		width: 0.4rem;
		height: 0.4rem;
		border-radius: 50%;
		background: currentColor;
		animation: dance 1.2s infinite;
	}
	.dance i:nth-child(2) {
		animation-delay: 0.15s;
	}
	.dance i:nth-child(3) {
		animation-delay: 0.3s;
	}
	@keyframes dance {
		0%, 60%, 100% { opacity: 0.45; }
		30% { opacity: 1; translate: 0 -0.25rem; }
	}
	.said,
	.over {
		max-width: none;
		padding: 0.6rem var(--side);
		background: #ffc530;
		color: var(--ink);
		font-weight: 800;
	}
	.said:empty {
		display: none;
	}
	form {
		display: flex;
		align-items: center;
		gap: 0.7rem;
		padding: 0.8rem var(--side);
		border-top: 3px solid var(--fg);
	}
	form input {
		flex: 1;
		min-width: 0;
		margin: 0;
	}
	form input::placeholder {
		color: inherit;
		opacity: 0.75;
	}
	form .btn {
		flex: none;
		min-height: 3rem;
		padding: 0 1.3rem;
		font-size: 1.15rem;
	}
	.btn:disabled {
		opacity: 0.6;
	}
	.add {
		flex: none;
		width: 2.75rem;
		height: 2.75rem;
	}
	.add svg {
		width: 2.4rem;
		fill: none;
		stroke: currentColor;
		stroke-width: 2.2;
	}
	.asks {
		padding: 1.1rem var(--side) 1.3rem;
		background: #ffc530;
		color: var(--ink);
		font-size: 1.15rem;
	}
	.asks p {
		max-width: none;
		overflow-wrap: anywhere;
	}
	.asks b {
		font-weight: 900;
	}
	.asks div {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.7rem 1rem;
		margin-top: 0.8rem;
	}
	@media (max-width: 820px) {
		.room {
			--side: 1.25rem;
		}
		.back {
			display: grid;
			flex: none;
		}
		header {
			gap: 0.5rem;
		}
		h2 {
			font-size: 1.6rem;
		}
		.talk header {
			--face: 2.5rem;
			min-height: 4.2rem;
		}
		.propose {
			display: none;
		}
		/* over the line of the name, so a trade has the whole width */
		.room:not(.talk) li > .dots {
			position: absolute;
			top: 0;
			right: 0.6rem;
		}
		.goesOn .words {
			padding-right: 1.5rem;
		}
		.talk .words {
			max-width: 85%;
		}
		.deal svg {
			width: 1.3rem;
		}
		.swapped > :global(*) {
			width: 2.2rem;
		}
		form {
			flex-wrap: wrap;
			gap: 0.5rem;
			padding-block: 0.6rem;
		}
		form .btn {
			padding: 0 1rem;
		}
		form .trade {
			flex: 1 0 100%;
			justify-content: center;
			min-height: 2.75rem;
		}
	}
	@media (prefers-reduced-motion: reduce) {
		.dance i {
			animation: none;
		}
	}
</style>
