<script lang="ts">
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { fill, type Locale } from '@girae/i18n';
	import { HTML_LANG, localized, type SiteTexts } from '#lib/i18n.ts';
	import type { SectionPage } from '#lib/server/player/store.ts';
	import { telegramTrpc } from '#lib/trpc/telegramClient.ts';
	import { changes } from './act.svelte';
	import Pages from './Pages.svelte';

	// from this price on, buying asks first
	const DEAR = 20_000;
	const SORTS = [undefined, 'novos', 'baratos', 'seus'] as const;

	let { shown, coins }: { shown: SectionPage; coins: number } = $props();
	const locale = $derived(page.data.locale as Locale);
	const t = $derived((page.data.site as SiteTexts).store);
	const num = (n: number) => n.toLocaleString(HTML_LANG[locale]);
	const price = (n: number) => fill(t.price, { price: num(n) });

	type Item = SectionPage['items']['rows'][number];
	let picked = $state.raw<Item>();
	const item = $derived(picked ?? shown.items.rows[0]);
	const id = $derived(item?.id);
	const has = (which: number) => shown.owned.includes(which);
	const mine = $derived(id !== undefined && has(id));
	const inUse = $derived(id !== undefined && shown.equipped === id);

	// what is for sale comes with the notice that it's a preview. what is already theirs doesn't, because it says to go on and buy
	let preview = $state.raw<{ of: number; url?: string }>();
	$effect(() => {
		if (id === undefined) return;
		const of = id;
		let stale = false;
		const { store, inventory } = telegramTrpc.telegram;
		const field = { background: 'backgroundId', sticker: 'stickerId', profile: 'designId' }[shown.type];
		(mine ? inventory.render.query({ [field]: of }) : store.preview.query({ itemId: of }))
			.then((made) => made?.url, () => undefined)
			.then((url) => { if (!stale) preview = { of, url }; });
		return () => { stale = true; };
	});
	const ready = $derived(preview?.of === id);

	// svelte-ignore state_referenced_locally
	let typed = $state(shown.query ?? '');
	$effect(() => { typed = shown.query ?? ''; });
	const to = (ver?: string, q?: string) => {
		const params = new URLSearchParams([['ver', ver], ['q', q]].filter((e): e is [string, string] => !!e[1]));
		return localized(`/beta/loja/${shown.section}`, locale) + (params.size ? `?${params}` : '');
	};
	const search = (e: SubmitEvent) => {
		e.preventDefault();
		picked = undefined;
		void goto(to(shown.sort === 'seus' ? undefined : shown.sort, typed.trim()), { reset: false });
	};

	const act = changes(() => t.failed);
	let dialog = $state<HTMLDialogElement>();
	const buy = () => {
		dialog?.close();
		if (!item) return;
		const { id: itemId, title } = item;
		void act.run(async () => {
			const result = await telegramTrpc.telegram.store.buy.mutate({ itemId });
			return result.ok ? fill(t.done, { name: title }) : t.refusals[result.reason];
		});
	};
	const use = () => act.run(async () => {
		if (id === undefined) return;
		const result = await telegramTrpc.telegram.store.equip.mutate({ itemId: id, type: shown.type });
		if (!result.ok) return t.failed;
	});
	const takeOff = () => act.run(async () => {
		await telegramTrpc.telegram.inventory.save.mutate(shown.type === 'sticker' ? { stickerId: null } : { designId: null });
	});
</script>

<div class="room">
	{#if item}
		<aside>
			<div class={{ picture: true, waiting: !ready }} aria-busy={!ready}>
				{#if preview?.url}<img src={preview.url} alt={fill(t.preview, { name: item.title })} />
				{:else if ready}<img class="alone" src={item.itemURL} alt={item.title} />{/if}
			</div>
			<div class="buy">
				<div>
					<h2>{item.title}</h2>
					<p>{mine ? t.owned : price(item.price)}</p>
				</div>
				{#if inUse}
					{#if shown.type === 'background'}<b>{t.inUse}</b>
					{:else}<button class="link" onclick={takeOff} disabled={act.busy}>{shown.type === 'sticker' ? t.takeOff : t.standard}</button>{/if}
				{:else if mine}<button class="btn pink" onclick={use} disabled={act.busy}>{t.use}</button>
				{:else if coins < item.price}<b>{fill(t.missing, { coins: num(item.price - coins) })}</b>
				{:else}<button class="btn pink" onclick={() => (item.price >= DEAR ? dialog?.showModal() : buy())} disabled={act.busy}>{t.buy}</button>{/if}
			</div>
			<p class="said" role="status">{act.said || (ready && !preview?.url ? t.previewFailed : '')}</p>
		</aside>
	{/if}

	<div class="list">
		<div class="head">
			<h1 class="title">{t.sections[shown.section].title}</h1>
			<form role="search" action={localized(`/beta/loja/${shown.section}`, locale)} onsubmit={search}>
				<input type="search" name="q" maxlength="100" placeholder={t.search} aria-label={t.search} enterkeyhint="search" bind:value={typed} />
			</form>
		</div>
		<nav aria-label={t.sections[shown.section].title}>
			{#each SORTS as sort (sort)}
				<a href={to(sort, sort === 'seus' ? undefined : shown.query)} aria-current={shown.sort === sort ? 'true' : undefined} onclick={() => (picked = undefined)}>{sort ? t.sorts[sort] : t.popular}</a>
			{/each}
		</nav>
		{#if shown.items.rows.length}
			<ul class={shown.type}>
				{#each shown.items.rows as row (row.id)}
					<li>
						<button onclick={() => (picked = row)} aria-pressed={row.id === id}>
							<img src={row.itemURL} alt="" loading="lazy" />
							<b>{row.title}</b>
							<span>{row.id === shown.equipped ? t.inUse : has(row.id) ? t.owned : num(row.price)}</span>
						</button>
					</li>
				{/each}
			</ul>
			<Pages of={shown.items} />
		{:else}
			<p class="none">{shown.query ? fill(t.noneFound, { query: shown.query }) : shown.sort === 'seus' ? t.noneOwned : t.noneOnSale}</p>
		{/if}
	</div>
</div>

<dialog bind:this={dialog} aria-labelledby="ask">
	{#if item}
		<h2 id="ask">{fill(t.ask, { name: item.title })}</h2>
		<p><b>{price(item.price)}</b></p>
		<div class="row">
			<button class="btn pink" onclick={buy}>{t.buy}</button>
			<button class="link" onclick={() => dialog?.close()}>{t.cancel}</button>
		</div>
	{/if}
</dialog>

<style>
	.room {
		display: grid;
		grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
		gap: 2.5rem;
		padding: 1.6rem var(--gut) 0;
	}
	/* alone, when there is nothing to preview */
	.list:first-child {
		grid-column: 1 / -1;
	}
	aside {
		position: sticky;
		top: calc(var(--bar) + 1.6rem);
		align-self: start;
	}
	.picture {
		aspect-ratio: 3 / 2;
		overflow: hidden;
		border: 4px solid var(--ink);
		border-radius: 0.8rem;
		background: #fff;
	}
	.picture img {
		width: 100%;
		height: 100%;
		object-fit: cover;
		transition: opacity 0.15s;
	}
	.picture .alone {
		object-fit: contain;
	}
	.waiting img {
		opacity: 0.35;
	}
	.buy {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.75rem 1.25rem;
		margin-top: 1rem;
	}
	.buy > :last-child {
		flex: none;
		max-width: 50%;
	}
	.buy h2 {
		font-size: 1.4rem;
		line-height: 1.15;
		overflow-wrap: anywhere;
	}
	.buy p {
		font-weight: 600;
	}
	.said {
		min-height: 1.6em;
		margin-top: 0.5rem;
		font-weight: 700;
	}
	.head {
		display: flex;
		align-items: center;
		gap: 1.5rem;
	}
	.head .title {
		font-size: 2.6rem;
	}
	form {
		flex: 1;
		min-width: 0;
	}
	input {
		margin: 0;
		border-radius: 0.7rem;
	}
	input::placeholder {
		color: var(--fg);
		opacity: 0.7;
	}
	.list > nav {
		display: flex;
		flex-wrap: wrap;
		gap: 0 1.4rem;
		margin: 0.5rem 0;
	}
	nav a {
		display: inline-flex;
		align-items: center;
		min-height: 2.75rem;
		font-weight: 700;
	}
	nav [aria-current] {
		text-decoration: none;
	}
	ul {
		display: grid;
		grid-template-columns: repeat(3, minmax(0, 1fr));
		gap: 1.2rem 0.9rem;
		padding: 0.4rem 0 0;
		list-style: none;
	}
	li button {
		display: block;
		width: 100%;
		text-align: left;
	}
	li img {
		width: 100%;
		aspect-ratio: 16 / 10;
		border: 3px solid var(--ink);
		border-radius: 0.55rem;
		background: #fff;
		object-fit: cover;
	}
	.sticker img {
		aspect-ratio: 1;
		padding: 0.6rem;
		object-fit: contain;
		/* there are black stickers and white ones */
		background: #8b7cf0;
	}
	[aria-pressed='true'] img {
		outline: 5px solid var(--magenta);
	}
	li b,
	li span {
		display: block;
		font-size: 0.875rem;
		line-height: 1.25;
	}
	li b {
		margin-top: 0.5rem;
		overflow-wrap: anywhere;
	}
	li button:hover b {
		text-decoration: underline;
	}
	li span {
		font-weight: 600;
	}
	.none {
		padding: 2rem 0 5rem;
		font-weight: 700;
		font-size: 1.25rem;
	}
	dialog p {
		margin-top: 0.4rem;
	}
	@media (max-width: 820px) {
		.room {
			grid-template-columns: minmax(0, 1fr);
			gap: 1rem;
			padding-top: 0;
		}
		aside {
			top: var(--bar);
			z-index: 3;
			margin: 0 calc(-1 * var(--gut));
			padding: 0.8rem var(--gut) 0.4rem;
			border-bottom: 3px solid var(--fg);
			background: var(--bg);
		}
		.buy {
			margin-top: 0.6rem;
		}
		.buy h2 {
			font-size: 1.125rem;
		}
		.buy .btn {
			min-height: 2.75rem;
			font-size: 1.0625rem;
		}
		.said {
			min-height: 0;
			margin: 0.3rem 0 0;
			font-size: 0.9375rem;
		}
		.head .title {
			font-size: 1.9rem;
		}
		.list > nav {
			flex-wrap: nowrap;
			gap: 0 1.1rem;
			margin-right: calc(-1 * var(--gut));
			padding-right: var(--gut);
			overflow-x: auto;
			white-space: nowrap;
			scrollbar-width: none;
		}
		ul {
			grid-template-columns: repeat(2, minmax(0, 1fr));
		}
		ul.sticker {
			grid-template-columns: repeat(3, minmax(0, 1fr));
		}
	}
	/* on a short screen it would leave no room for the list */
	@media (max-width: 820px) and (max-height: 700px) {
		aside {
			position: static;
		}
	}
</style>
