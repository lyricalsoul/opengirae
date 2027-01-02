<script lang="ts">
	import { page } from '$app/state';
	import { fill, plural, type Locale } from '@girae/i18n';
	import { cleanFolderName, folderNameProblem, MAX_FOLDER_NAME } from '@girae/database/folderRules';
	import { HTML_LANG, localized, type SiteTexts } from '#lib/i18n.ts';
	import type { ItemPage } from '#lib/server/player/shelf.ts';
	import { telegramTrpc } from '#lib/trpc/telegramClient.ts';
	import { changes } from './act.svelte';
	import { hueOf, keyOf } from './keys';
	import Picture from './Picture.svelte';

	let { item }: { item: ItemPage } = $props();
	const locale = $derived(page.data.locale as Locale);
	const site = $derived(page.data.site as SiteTexts);
	const t = $derived(site.cards);
	const num = (n: number) => n.toLocaleString(HTML_LANG[locale]);
	const [bg, on, small] = $derived(hueOf(item.hue));
	const rarity = $derived((site.landing.machine.rarities as Record<string, string>)[item.rarity] ?? item.rarity);
	const has = $derived(item.count > 0);
	const inside = $derived(item.folders.filter((f) => f.has).length);
	const square = $derived(item.kind === 'discoteca');
	const about = $derived([
		rarity, item.artist,
		has ? fill(plural(locale, t.have, item.count), { count: num(item.count) }) : item.inAuction ? undefined : t.haveNone,
		item.inAuction ? t.inAuction : undefined,
	].filter(Boolean).join(', '));

	const act = changes(() => t.failed);
	const router = $derived(telegramTrpc.telegram[item.kind]);
	const refusal = (reason: string) => t.refusals[reason as keyof typeof t.refusals] ?? t.failed;

	const favorite = () => act.run(async () => {
		const { id } = item;
		await (item.type
			? telegramTrpc.telegram.inventory.saveProfile.mutate(item.type === 'album' ? { favoriteAlbumId: id } : { favoriteSongId: id })
			: telegramTrpc.telegram.cards.setFavorite.mutate({ id }));
	});
	const wish = () => act.run(async () => void (await (item.onWishlist ? router.wishlistRemove : router.wishlistAdd).mutate({ id: item.id })));
	const lock = () => act.run(async () => void (await router.setTradable.mutate({ id: item.id, tradable: !item.tradable })));

	let discarding = $state<HTMLDialogElement>();
	let quantity = $state(1);
	const askDiscard = () => {
		quantity = 1;
		discarding?.showModal();
	};
	const discard = (e: SubmitEvent) => {
		e.preventDefault();
		discarding?.close();
		void act.run(async () => {
			const result = await router.discard.mutate({ id: item.id, quantity });
			return result ? fill(t.discarding.done, { coins: num(result.coinsAwarded) }) : t.discarding.notThatMany;
		});
	};

	let picking = $state<HTMLDialogElement>();
	let newName = $state('');
	const put = (folder: { id: number; has: boolean }) => act.run(async () => {
		const { add, take } = telegramTrpc.telegram.folders;
		const change = { id: folder.id, ids: [item.id] };
		if (folder.has) return void (await take.mutate(change));
		const result = await add.mutate(change);
		if (!result.ok) return refusal(result.reason);
	});
	const create = (e: SubmitEvent) => {
		e.preventDefault();
		const name = cleanFolderName(newName);
		void act.run(async () => {
			const problem = folderNameProblem(name);
			if (problem) return refusal(problem);
			const { create, add } = telegramTrpc.telegram.folders;
			const made = await create.mutate({ name, kind: item.kind, text: '' });
			if (!made.ok) return refusal(made.reason);
			newName = '';
			await add.mutate({ id: made.id, ids: [item.id] });
		});
	};
</script>

<section class="room" style="--cat:{bg};--on:{on};--small:{small}">
	<div class={{ picture: true, square, faded: !has && !item.inAuction }}><Picture id={item.id} name={item.name} src={item.imageUrl} {square} rarity={item.rarity} label /></div>
	<div>
		{#if item.from}<a href={localized(`/beta/cards/${item.from.key}`, locale)}>{item.from.name}</a>{/if}
		<h1 class="title">{item.name}</h1>
		<p class="about">{about}. {fill(t.number, { id: item.id })}.</p>
		<p class="said" role="status">{act.said}</p>
		<div class="row">
			{#if has}
				<button class="btn" onclick={favorite} disabled={act.busy || item.isFavorite}>{item.isFavorite ? t.isFavorite : t.favorite}</button>
				<button class="btn" onclick={() => picking?.showModal()}>{inside ? fill(plural(locale, t.inFolders, inside), { count: num(inside) }) : t.putInFolder}</button>
			{:else}
				<button class="btn" onclick={wish} disabled={act.busy}>{item.onWishlist ? t.removeWish : t.addWish}</button>
				{#if item.market}<a class="btn" href={localized(`/beta/mercado?quer=${keyOf(item.kind, item.id)}`, locale)}>{t.findTrade}</a>{/if}
			{/if}
		</div>
		<div class="more">
			{#if has}
				<button class="link" onclick={wish} disabled={act.busy}>{item.onWishlist ? t.removeWish : t.addWish}</button>
				<button class="link" onclick={lock} disabled={act.busy}>{item.tradable ? t.lock : t.unlock}</button>
				<button class="link" onclick={askDiscard} disabled={act.busy}>{t.discard}</button>
			{:else}
				<button class="link" onclick={() => picking?.showModal()}>{inside ? fill(plural(locale, t.inFolders, inside), { count: num(inside) }) : t.putInFolder}</button>
			{/if}
		</div>
		{#if item.from && item.from.cards.length}
			<p class="from"><b>{item.from.name}</b> {fill(t.progress, { owned: num(item.from.owned), total: num(item.from.total) })}</p>
			<div class="others">
				{#each item.from.cards as card (card.id)}<a href={localized(`/beta/card/${keyOf(item.kind, card.id)}`, locale)}><Picture id={card.id} name={card.name} src={card.imageUrl} {square} small label /></a>{/each}
			</div>
		{/if}
	</div>
</section>

<dialog bind:this={discarding} aria-labelledby="discard">
	<form onsubmit={discard}>
		<h2 id="discard">{fill(t.discarding.title, { name: item.name })}</h2>
		{#if item.count > 1}<label>{t.discarding.quantity}<input class="few" type="number" inputmode="numeric" min="1" max={Math.min(item.count, 999)} required bind:value={quantity} /></label>{/if}
		<p>{fill(t.discarding.note, { coins: num(item.worth * (quantity || 0)) })}</p>
		<div class="row">
			<button class="btn red">{t.discard}</button>
			<button class="link" type="button" onclick={() => discarding?.close()}>{t.cancel}</button>
		</div>
	</form>
</dialog>

<dialog bind:this={picking} aria-labelledby="folders">
	<h2 id="folders">{t.putInFolder}</h2>
	<ul>
		{#each item.folders as f (f.id)}<li><label><input type="checkbox" checked={f.has} disabled={act.busy} onchange={() => put(f)} />{f.name}</label></li>{/each}
	</ul>
	<form class="new" onsubmit={create}>
		<label>{t.folders.newName}<input maxlength={MAX_FOLDER_NAME} bind:value={newName} /></label>
		<button class="btn" disabled={act.busy || !newName.trim()}>{t.folders.create}</button>
	</form>
	<p role="alert">{act.said}</p>
	<div class="row"><button class="btn pink" onclick={() => picking?.close()}>{t.close}</button></div>
</dialog>

<style>
	.room {
		--sticker: none;
		display: grid;
		grid-template-columns: minmax(0, 24rem) minmax(0, 1fr);
		gap: clamp(2rem, 6vw, 5.5rem);
		align-items: center;
		align-content: center;
		min-height: var(--room);
		padding: 2.5rem var(--gut) 3.5rem;
		background: var(--cat);
		color: var(--small);
	}
	.room :focus-visible {
		outline-color: var(--on);
	}
	.picture {
		rotate: -2deg;
	}
	.faded {
		opacity: 0.55;
	}
	.room > div > a {
		display: inline-flex;
		align-items: center;
		min-height: 2.75rem;
		font-weight: 700;
	}
	h1 {
		color: var(--on);
		margin-bottom: 0.7rem;
	}
	.about::first-letter {
		text-transform: uppercase;
	}
	p {
		max-width: 34rem;
	}
	.said:not(:empty) {
		margin-top: 1rem;
		font-weight: 700;
	}
	.more {
		display: flex;
		flex-wrap: wrap;
		gap: 0.25rem 2rem;
		margin-top: 1rem;
	}
	.btn:disabled {
		text-decoration: none;
	}
	.from {
		margin-top: 1.75rem;
	}
	.others {
		display: flex;
		flex-wrap: wrap;
		gap: 0.7rem;
		margin-top: 0.7rem;
	}
	.others a {
		width: 4.9rem;
	}
	dialog p {
		margin-top: 1rem;
	}
	dialog p:empty {
		display: none;
	}
	.few {
		width: 8rem;
	}
	ul {
		max-height: 40svh;
		margin-top: 0.75rem;
		padding: 0;
		overflow-y: auto;
		list-style: none;
	}
	ul label {
		display: flex;
		align-items: center;
		gap: 0.75rem;
		min-height: 2.75rem;
		margin: 0;
		overflow-wrap: anywhere;
	}
	[type='checkbox'] {
		flex: none;
		width: 1.4rem;
		min-height: 1.4rem;
		margin: 0;
		accent-color: var(--magenta);
	}
	.new {
		display: flex;
		align-items: flex-end;
		gap: 0.75rem;
	}
	.new label {
		flex: 1;
	}
	.new .btn {
		min-height: 3rem;
		padding: 0 1rem;
		font-size: 1.0625rem;
	}
	@media (max-width: 820px) {
		.room {
			grid-template-columns: minmax(0, 1fr);
			gap: 1.5rem;
			align-content: start;
			padding-top: 1.75rem;
		}
		.picture {
			width: min(62%, 15rem);
			justify-self: center;
		}
		.room .btn {
			width: 100%;
			justify-content: center;
			font-size: 1.125rem;
		}
		.others a {
			width: calc((100% - 3.5rem) / 6);
		}
	}
</style>
