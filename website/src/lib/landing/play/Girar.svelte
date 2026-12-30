<script lang="ts">
	import { onMount, tick } from 'svelte';
	import { page } from '$app/state';
	import { fill, plural, type Locale } from '@girae/i18n';
	import { HTML_LANG, localized, type SiteTexts } from '$lib/i18n';
	import { telegramTrpc } from '$lib/trpc/telegramClient';
	import type { DrawPage, Played } from '$lib/server/player/draws';
	import Picture from './Picture.svelte';

	type Answer = Played['answer'];
	type Open = Extract<Answer, { state: 'open' }>;
	type Drawn = Extract<Answer, { state: 'drawn' }>;
	type Many = Extract<Answer, { state: 'many' }>;

	// background and the color that reads on it
	const HUES = [['#ff2e88', '#fff'], ['#33e6da', '#120e16'], ['#ffc530', '#120e16'], ['#5b86ff', '#fff'], ['#ff7a45', '#120e16']];
	const EVENT = ['#120e16', '#fff'];
	const FANS = 4;
	const LOAD_MS = 3000;

	let { game, purse = $bindable() }: { game: DrawPage; purse: DrawPage['purse'] } = $props();
	const locale = $derived(page.data.locale as Locale);
	const t = $derived((page.data.site as SiteTexts).draw);
	const num = (n: number) => n.toLocaleString(HTML_LANG[locale]);
	const draws = (n: number) => fill(plural(locale, t.draws, n), { count: num(n) });
	const time = (at: number) => new Date(at).toLocaleTimeString(HTML_LANG[locale], { timeStyle: 'short' });
	const date = (at: number) => new Date(at).toLocaleDateString(HTML_LANG[locale], { day: 'numeric', month: 'long' });

	// svelte-ignore state_referenced_locally
	let view = $state<Open | Drawn | Many | null>(game.open);
	// svelte-ignore state_referenced_locally
	let categoryId = $state(game.open?.categoryId);
	// svelte-ignore state_referenced_locally
	let daily = $state(game.daily);
	// svelte-ignore state_referenced_locally
	let last = $state(game.last);
	let busy = $state(false);
	let said = $state('');
	let rolling = $state(false);
	let strip = $state<string[]>([]);
	// only in the browser: the server doesn't know the player's time zone
	let now = $state(0);
	let heading = $state<HTMLElement>();
	let dialog = $state<HTMLDialogElement>();
	let quantity = $state(1);
	let where = $state('any');

	// events come first, and don't change the color of the others
	const events = $derived(game.categories.filter((c) => c.until).length);
	const hue = (i: number, isEvent: boolean) => {
		const [bg, on] = isEvent ? EVENT : HUES[Math.max(0, i - events) % HUES.length];
		return `--cat:${bg};--on:${on}`;
	};
	const index = $derived(game.categories.findIndex((c) => c.id === categoryId));
	const category = $derived(game.categories[index]);
	const field = $derived(hue(index, !!category?.until));

	onMount(() => {
		now = Date.now();
		const clock = setInterval(() => {
			now = Date.now();
			if (view?.state === 'open' && !busy && now > view.until) void show(null, t.problems.expired);
		}, 1000);
		return () => clearInterval(clock);
	});

	async function show(next: typeof view, message = '') {
		view = next;
		said = message;
		await tick();
		heading?.focus({ preventScroll: true });
		scrollTo(0, 0);
	}

	const isProblem = (state: string): state is keyof typeof t.problems => state in t.problems;

	async function follow({ answer, purse: after }: Played) {
		if (after) purse = after;
		if (answer.state === 'open') {
			categoryId = answer.categoryId;
			return show(answer, answer.missed ? t.missed : '');
		}
		if (answer.state === 'drawn') {
			await roll(answer);
			last = [answer.card, ...last].flatMap(({ id, name, imageUrl }) => (imageUrl ? [{ id, name, imageUrl }] : [])).slice(0, FANS);
			return;
		}
		if (answer.state === 'many') return show(answer);
		// the page for no draws left already says it
		if (answer.state === 'spent') return show(null);
		const text = isProblem(answer.state) ? t.problems[answer.state] : t.problems.failed;
		const message = answer.state === 'over' ? fill(t.problems.over, { name: answer.name }) : text;
		// a collection can be tried again when only the connection failed
		await show(answer.state === 'failed' ? view : null, message);
	}

	// one at a time: a second click while the first is on its way does nothing
	async function run(what: () => Promise<unknown>) {
		if (busy) return;
		busy = true;
		said = '';
		try {
			await what();
		} catch (e) {
			// the session ended in another tab
			if (['signed_out', 'expired', 'never_played', 'banned'].includes((e as Error).message)) location.assign(localized('/beta/entrar', locale));
			else said = t.problems.failed;
		} finally {
			busy = false;
		}
	}

	const start = (id: number) => run(async () => follow(await telegramTrpc.telegram.draws.start.mutate({ categoryId: id })));
	const choose = (collectionId: number) => run(async () => {
		if (view?.state === 'open') await follow(await telegramTrpc.telegram.draws.choose.mutate({ drawId: view.drawId, collectionId }));
	});
	const many = () => run(async () => {
		dialog?.close();
		const asked = Math.min(Math.max(1, Math.trunc(quantity) || 1), 1000);
		await follow(await telegramTrpc.telegram.draws.many.mutate({ quantity: asked, where: where === 'any' || where === 'favorites' ? where : { categoryId: Number(where) } }));
	});
	const collect = () => run(async () => {
		const { reward, purse: after } = await telegramTrpc.telegram.draws.daily.mutate();
		if (after) purse = after;
		daily.collected = true;
		if (!reward) said = t.daily.already;
		else said = [fill(t.daily.got, { coins: num(reward.coins) }), ...(reward.extraDraws ? [fill(t.daily.extra, { draws: reward.extraDraws })] : [])].join(' ');
	});

	const load = (src: string) => Promise.race([
		Object.assign(new Image(), { src }).decode().catch(() => {}),
		new Promise((done) => setTimeout(done, LOAD_MS)),
	]);

	// pictures already on the page roll past, so nothing else is downloaded
	async function roll(answer: Drawn) {
		const past = [...(view?.state === 'open' ? view.options.map((o) => o.imageUrl) : []), ...(category?.cards.map((c) => c.imageUrl) ?? [])].filter((src) => src !== null);
		const src = answer.card.imageUrl;
		if (src) await load(src);
		strip = [...new Set(past)].filter((s) => s !== src);
		rolling = !!src && strip.length > 2 && !matchMedia('(prefers-reduced-motion: reduce)').matches;
		await show(answer);
	}

	function ask() {
		quantity = Math.min(purse.left, 1000);
		where = game.hasFavorites ? 'favorites' : 'any';
		dialog?.showModal();
	}

	const nextHour = $derived((Math.floor(now / 3_600_000) + 1) * 3_600_000);
</script>

<svelte:window onpointerdown={() => (rolling = false)} onkeydown={() => (rolling = false)} />

{#snippet extras(answer: Drawn | Many)}
	{#each answer.completed as { name, coins } (name)}<p class="extra">{fill(t.completed, { name, coins: num(coins) })}</p>{/each}
	{#if answer.wanted}<p class="extra">{fill(t.wanted, { name: answer.wanted.name, coins: num(answer.wanted.reward) })}</p>{/if}
{/snippet}

{#snippet tag()}
	{#if !daily.collected}
		<button class="daily" onclick={collect} disabled={busy}>
			<b>{fill(t.daily.collect, { coins: num(daily.coins) })}</b>
			<span class="week" aria-hidden="true">{#each { length: 7 }, i (i)}<i class={{ on: i < daily.streak % 7 }}></i>{/each}</span>
			<span class="sr">{fill(plural(locale, t.daily.streak, daily.streak), { count: daily.streak })}</span>
		</button>
	{/if}
{/snippet}

<p class="said" role="status">{said}</p>

{#if view?.state === 'open'}
	<section class="field" style={field}>
		<div>
			<div class="head">
				<h1 class="title" tabindex="-1" bind:this={heading}>{category?.name ?? t.title}</h1>
				<p>{now ? fill(t.until, { time: time(view.until) }) : ''}</p>
			</div>
			<div class={{ options: true, waiting: busy }}>
				{#each view.options as option (option.id)}
					<button onclick={() => choose(option.id)} disabled={busy}>
						<Picture id={option.id} name={option.name} src={option.imageUrl} square={!!option.entryType} />
						<b>{option.name}</b>
						<span>{fill(t.progress, { owned: num(option.owned), total: num(option.total) })}</span>
						{#if option.isGoal}<strong>{t.favorite}</strong>{/if}
					</button>
				{/each}
			</div>
		</div>
	</section>
{:else if view?.state === 'drawn'}
	{const { card, from, progress } = $derived(view)}
	{const square = $derived(!!card.entryType)}
	<section class={{ field: true, rolling }} style={field}>
		<div class="result">
			<div class={{ prize: true, square }}>
				<Picture id={card.id} name={card.name} src={card.imageUrl} {square} />
				{#if rolling}
					<div class="reel" style="--n:{strip.length}" onanimationend={() => (rolling = false)}>
						{#each [...strip, card.imageUrl!] as src, i (i)}<div><Picture id={i === strip.length ? card.id : i} name="" {src} {square} /></div>{/each}
					</div>
				{/if}
			</div>
			<div class="got">
				<p class="title">{card.count === 1 ? t.isNew : t.oneMore}</p>
				<h1 tabindex="-1" bind:this={heading}>{card.name}</h1>
				<p>{[card.rarity, card.collection, ...card.tags].filter(Boolean).join(', ')}</p>
				{#if card.count === 1 && progress}
					<p class="count">{from.name}: {fill(t.progress, { owned: num(progress.owned), total: num(progress.total) })}</p>
					<div class="bar" aria-hidden="true"><i style="width:{(100 * progress.owned) / progress.total}%"></i></div>
				{:else if card.threshold && card.count >= card.threshold}
					<p class="count">{fill(t.cativeiro, { count: num(card.count) })}</p>
				{:else if card.threshold}
					<p class="count">{fill(t.copies, { count: num(card.count), needed: num(card.threshold) })}</p>
					<div class="bar" aria-hidden="true"><i style="width:{(100 * card.count) / card.threshold}%"></i></div>
				{/if}
				{@render extras(view)}
				<div class="row">
					{#if purse.left > 0 && category}
						<button class="btn" onclick={() => start(category.id)} disabled={busy}>{t.again}</button>
						<button class="link" onclick={() => show(null)} disabled={busy}>{t.other}</button>
					{:else}
						<button class="btn" onclick={() => show(null)}>{t.next}</button>
					{/if}
				</div>
			</div>
		</div>
	</section>
{:else if view?.state === 'many'}
	<section class="batch">
		<div class="head">
			<h1 class="title" tabindex="-1" bind:this={heading}>{t.many.done}</h1>
			<p>{fill(t.many.used, { cards: fill(plural(locale, t.many.different, view.cards.length), { count: num(view.cards.length) }), draws: draws(view.used) })}</p>
			<button class="btn pink" onclick={() => show(null)}>{t.next}</button>
		</div>
		{@render extras(view)}
		<ul>
			{#each view.cards as card (`${card.entryType}${card.id}`)}
				<li>
					<Picture id={card.id} name={card.name} src={card.imageUrl} square={!!card.entryType} />
					{#if card.count > 1}<em>{num(card.count)}×</em>{/if}
					<b>{card.name}</b>
					{#if card.isNew}<strong>{t.many.isNew}</strong>{/if}
				</li>
			{/each}
		</ul>
	</section>
{:else if purse.left === 0}
	<section class="over">
		<div>
			{@render tag()}
			<h1 class="title" tabindex="-1" bind:this={heading}>{t.noneLeft}</h1>
			<p>{now ? fill(t.nextAt, { count: Math.min(game.perHour, purse.max), time: time(nextHour) }) : ''}</p>
			<a class="btn pink" href="/app?tab=loja" data-sveltekit-reload>{t.buy}</a>
		</div>
		<div class="lately" aria-hidden="true">{#each last as card (card.id)}<Picture {...card} src={card.imageUrl} />{/each}</div>
	</section>
{:else}
	<section class="choice">
		<div class="top">
			<h1 tabindex="-1" bind:this={heading}>{draws(purse.left)}</h1>
			<button class="link" onclick={ask} disabled={busy}>{t.many.start}</button>
			{@render tag()}
		</div>
		<div class={{ bands: true, waiting: busy }} role="group" aria-label={t.pick}>
			{#each game.categories as c, i (c.id)}
				<button style={hue(i, !!c.until)} onclick={() => start(c.id)} disabled={busy}>
					<span class="title">{c.name}{#if c.until && now}<small>{fill(t.eventUntil, { date: date(c.until), time: time(c.until) })}</small>{/if}</span>
					<span class="peek" aria-hidden="true">{#each c.cards as card (card.id)}<Picture {...card} src={card.imageUrl} square={c.square} />{/each}</span>
				</button>
			{/each}
		</div>
	</section>
{/if}

<dialog bind:this={dialog} aria-labelledby="many">
	<form onsubmit={(e) => { e.preventDefault(); void many(); }}>
		<h2 id="many">{t.many.title}</h2>
		<label>{t.many.quantity}<input type="number" inputmode="numeric" min="1" max={Math.min(purse.left, 1000)} required bind:value={quantity} /></label>
		<label>{t.many.where}
			<select bind:value={where}>
				{#if game.hasFavorites}<option value="favorites">{t.many.favorites}</option>{/if}
				<option value="any">{t.many.any}</option>
				{#each game.categories as c (c.id)}<option value={String(c.id)}>{c.name}</option>{/each}
			</select>
		</label>
		<div class="row">
			<button class="btn pink">{t.many.go}</button>
			<button class="link" type="button" onclick={() => dialog?.close()}>{t.many.cancel}</button>
		</div>
	</form>
</dialog>

<style>
	h1 {
		font-weight: 900;
		letter-spacing: -0.03em;
		line-height: 1;
		overflow-wrap: anywhere;
	}
	h1:focus {
		outline: none;
	}
	.title {
		max-width: none;
		font: italic 900 clamp(2rem, 4.6vw, 4rem) / 1.05 'Girae Title', 'Girae Text', Arial, sans-serif;
		letter-spacing: -0.02em;
	}
	.said {
		max-width: none;
		padding: 0.6rem var(--gut) 0.7rem;
		background: var(--cyan);
		color: var(--ink);
		font-weight: 700;
	}
	.said:empty {
		padding: 0;
	}
	.link {
		min-height: 2.75rem;
		font-weight: 700;
		text-decoration: underline;
		text-underline-offset: 0.2em;
	}
	.btn {
		display: inline-flex;
		align-items: center;
		min-height: 3.25rem;
		padding: 0 1.6rem;
		border: 4px solid var(--ink);
		border-radius: 0.75rem;
		background: #fff;
		color: var(--ink);
		font-weight: 800;
		font-size: 1.25rem;
		text-decoration: none;
	}
	.btn:hover {
		text-decoration: underline;
	}
	.pink {
		background: var(--magenta);
	}
	button:disabled {
		cursor: default;
	}
	.row {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.75rem 1.5rem;
		margin-top: 1.5rem;
	}
	.waiting {
		opacity: 0.6;
	}

	.choice {
		display: flex;
		flex-direction: column;
		min-height: calc(100svh - var(--bar));
	}
	.top {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.5rem 1.75rem;
		min-height: 5.5rem;
		padding: 0.75rem var(--gut);
	}
	.top h1 {
		font-size: 2.6rem;
	}
	.daily {
		margin-left: auto;
		padding: 0.5rem 1rem 0.65rem;
		background: var(--yellow);
		color: var(--ink);
		text-align: left;
		rotate: -1.5deg;
	}
	.daily:hover {
		rotate: 0deg;
	}
	.daily b {
		font-weight: 900;
		font-size: 1.3rem;
		letter-spacing: -0.01em;
	}
	.week {
		display: flex;
		gap: 0.3rem;
		margin-top: 0.3rem;
	}
	.week i {
		width: 1.35rem;
		height: 0.55rem;
		border: 2.5px solid var(--ink);
		border-radius: 0.2rem;
	}
	.week .on {
		background: var(--ink);
	}
	.bands {
		flex: 1;
		display: flex;
		flex-direction: column;
	}
	.bands button {
		flex: 1 1 0;
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 2rem;
		min-height: 7.6rem;
		padding: 0 var(--gut);
		overflow: hidden;
		background: var(--cat);
		color: var(--on);
		text-align: left;
	}
	.bands button:focus-visible {
		outline-color: var(--on);
		outline-offset: -8px;
	}
	small {
		display: block;
		color: var(--yellow);
		font: 700 1.0625rem 'Girae Text', Arial, sans-serif;
		letter-spacing: 0;
	}
	.peek {
		display: flex;
		align-self: flex-start;
		height: 0;
		padding-top: 1.2rem;
	}
	.peek > :global(*) {
		flex: none;
		width: 8.6rem;
		height: max-content;
		margin-left: -1rem;
		transition: translate 0.2s ease-out;
	}
	.peek > :global(:nth-child(odd)) {
		rotate: -5deg;
	}
	.peek > :global(:nth-child(even)) {
		rotate: 4deg;
	}
	.bands button:enabled:hover .peek > :global(*) {
		translate: 0 -0.6rem;
	}

	.field {
		--bg: #fff;
		--fg: #120e16;
		--sticker: none;
		display: grid;
		align-items: center;
		min-height: calc(100svh - var(--bar));
		padding: 2rem var(--gut) 3rem;
		overflow: hidden;
		background: var(--cat);
		color: var(--on);
	}
	.head {
		display: flex;
		flex-wrap: wrap;
		align-items: end;
		justify-content: space-between;
		gap: 0.5rem 2rem;
		margin-bottom: 1.75rem;
	}
	.head p {
		font-weight: 600;
	}
	.options {
		display: flex;
		flex-wrap: wrap;
		gap: 1.75rem 1.5rem;
	}
	.options button {
		position: relative;
		flex: 0 1 11.5rem;
		min-width: 0;
		align-self: flex-start;
		text-align: left;
	}
	.options button > :global(:first-child) {
		transition: translate 0.2s;
	}
	.options button:enabled:hover > :global(:first-child) {
		translate: 0 -0.5rem;
	}
	.options b {
		display: block;
		margin: 0.7rem 0 0.15rem;
		font-weight: 900;
		font-size: 1.2rem;
		line-height: 1.1;
		overflow-wrap: anywhere;
	}
	.options span {
		display: block;
	}
	.options strong {
		position: absolute;
		top: -0.6rem;
		left: -0.5rem;
		padding: 0.1rem 0.55rem 0.2rem;
		background: var(--ink);
		color: var(--yellow);
		font-weight: 800;
		font-size: 1rem;
		rotate: -4deg;
	}

	.result {
		display: grid;
		grid-template-columns: minmax(0, 5fr) minmax(0, 6fr);
		gap: 2rem 4.5rem;
		align-items: center;
	}
	.prize {
		position: relative;
		width: min(100%, 23rem, 46svh);
		justify-self: end;
		rotate: -3deg;
	}
	.prize.square {
		width: min(100%, 25rem, 62svh);
	}
	.reel {
		position: absolute;
		inset: 0;
		display: flex;
		gap: 1.4rem;
		animation: reel 1.05s cubic-bezier(0.1, 0.62, 0.16, 1) both;
	}
	.reel > div {
		flex: none;
		width: 100%;
	}
	.rolling .prize {
		rotate: 0deg;
	}
	.rolling .prize > :global(:first-child),
	.rolling .got {
		visibility: hidden;
	}
	@keyframes reel {
		to {
			translate: calc(var(--n) * (-100% - 1.4rem)) 0;
		}
	}
	.got h1 {
		margin: 0.4rem 0 0.5rem;
		font-size: clamp(1.9rem, 4vw, 3.2rem);
		line-height: 1.05;
	}
	.count {
		margin-top: 1rem;
		font-weight: 600;
	}
	.bar {
		width: min(100%, 22rem);
		height: 1.3rem;
		margin-top: 0.4rem;
		overflow: hidden;
		border: 3px solid var(--ink);
		border-radius: 0.6rem;
		background: #fff;
	}
	.bar i {
		display: block;
		height: 100%;
		background: var(--ink);
	}
	.extra {
		max-width: 32rem;
		margin-top: 0.9rem;
		padding: 0.5rem 0.9rem 0.6rem;
		background: var(--ink);
		color: #fff;
		font-weight: 600;
	}

	.batch {
		padding: 2rem var(--gut) 4rem;
	}
	.batch .extra {
		background: var(--yellow);
		color: var(--ink);
	}
	/* a black frame on a black page */
	:global([data-theme='dark']) :is(ul, .lately) :global(.frame) {
		filter: invert(1);
	}
	.batch .head {
		justify-content: flex-start;
		align-items: center;
	}
	.batch .head .btn {
		margin-left: auto;
	}
	ul {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(8rem, 1fr));
		gap: 1.5rem 1.25rem;
		margin-top: 1.5rem;
		padding: 0;
		list-style: none;
	}
	li {
		position: relative;
		align-self: end;
	}
	li b {
		display: block;
		margin-top: 0.4rem;
		font-weight: 700;
		font-size: 1rem;
		line-height: 1.2;
		overflow-wrap: anywhere;
	}
	li em,
	li strong {
		position: absolute;
		top: -0.4rem;
		padding: 0 0.45rem 0.1rem;
		color: var(--ink);
		font-style: normal;
		font-weight: 900;
		font-size: 1rem;
	}
	li em {
		right: -0.3rem;
		background: var(--yellow);
	}
	li strong {
		left: -0.3rem;
		background: var(--cyan);
	}

	.over {
		display: grid;
		grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
		gap: 3rem;
		align-items: center;
		min-height: calc(100svh - var(--bar));
		padding: 2rem var(--gut);
	}
	.over .daily {
		margin: 0 0 2rem;
	}
	.over p {
		margin: 1rem 0 1.5rem;
	}
	.lately {
		display: flex;
		justify-content: center;
	}
	.lately > :global(*) {
		flex: none;
		width: min(30%, 11rem);
		margin: 0 -2%;
	}
	.lately > :global(:nth-child(odd)) {
		rotate: -6deg;
	}
	.lately > :global(:nth-child(even)) {
		rotate: 5deg;
	}

	dialog {
		width: min(26rem, calc(100vw - 2.5rem));
		margin: auto;
		padding: 1.75rem;
		border: 4px solid var(--fg);
		border-radius: 0.75rem;
		background: var(--bg);
		color: var(--fg);
	}
	dialog::backdrop {
		background: rgb(18 14 22 / 0.7);
	}
	h2 {
		font-weight: 900;
		font-size: 1.75rem;
		letter-spacing: -0.02em;
	}
	label {
		display: block;
		margin-top: 1rem;
		font-weight: 700;
	}
	input,
	select {
		display: block;
		width: 100%;
		min-height: 3rem;
		margin-top: 0.35rem;
		padding: 0 0.75rem;
		border: 3px solid var(--fg);
		border-radius: 0.5rem;
		background: var(--bg);
		color: var(--fg);
		font: inherit;
	}
	input {
		width: 8rem;
	}

	@media (max-width: 820px) {
		.choice .top {
			gap: 0.25rem 0.75rem;
			min-height: 5rem;
		}
		.top h1 {
			font-size: 2rem;
		}
		.top .link {
			order: 1;
			width: 100%;
			text-align: left;
		}
		.daily b {
			font-size: 1.1rem;
		}
		.bands button {
			min-height: 6.2rem;
			gap: 0.75rem;
		}
		.bands .title {
			font-size: 1.5rem;
		}
		.peek {
			padding-top: 0.9rem;
		}
		.peek > :global(*) {
			width: 5.6rem;
		}
		.peek > :global(:nth-child(n + 3)) {
			display: none;
		}
		.field {
			align-items: start;
		}
		.options {
			display: grid;
			grid-template-columns: repeat(2, minmax(0, 1fr));
		}
		.options:has(> :nth-child(5)) {
			grid-template-columns: repeat(3, minmax(0, 1fr));
			gap: 1.5rem 0.9rem;
		}
		.options:has(> :nth-child(5)) b {
			font-size: 1rem;
		}
		.result,
		.over {
			grid-template-columns: minmax(0, 1fr);
		}
		.prize {
			width: min(68%, 34svh);
			justify-self: start;
		}
		.over {
			align-content: start;
		}
		ul {
			grid-template-columns: repeat(3, minmax(0, 1fr));
		}
		.batch .head .btn {
			margin-left: 0;
		}
	}
	@media (prefers-reduced-motion: reduce) {
		.peek > :global(*),
		.options button > :global(:first-child) {
			transition: none;
		}
	}
</style>
