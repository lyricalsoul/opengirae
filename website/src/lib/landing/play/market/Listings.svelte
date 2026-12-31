<script lang="ts">
	import { page } from '$app/state';
	import { fill, plural, type Locale } from '@girae/i18n';
	import { HTML_LANG, localized, type SiteTexts } from '#lib/i18n.ts';
	import type { View } from '#lib/server/player/market.ts';
	import { telegramTrpc } from '#lib/trpc/telegramClient.ts';
	import Item from './Item.svelte';
	import { deals, namesOf, rowKey } from './items.svelte';

	let { shown }: { shown: View<'listings'> } = $props();
	const locale = $derived(page.data.locale as Locale);
	const t = $derived((page.data.site as SiteTexts).market);
	const num = (n: number) => n.toLocaleString(HTML_LANG[locale]);
	type Listing = (typeof shown.rows)[number];
	const wants = (l: Listing) => namesOf([...l.options.map((o) => ({ name: namesOf(o, t.and) })), ...(l.wantsWishlist ? [{ name: t.making.wishlist }] : [])], t.or);
	const days = (l: Listing) => Math.max(1, Math.ceil((l.expiresAt.getTime() - Date.now()) / 86_400_000));

	const act = deals(() => t.failed);
	let removing = $state<number>();
	let dialog = $state<HTMLDialogElement>();
	const remove = () => {
		dialog?.close();
		const listingId = removing;
		if (listingId !== undefined) void act.run(async () => ({ said: (await telegramTrpc.telegram.trades.close.mutate({ listingId })) ? '' : t.refusals.gone }));
	};
</script>

<section>
	{#each shown.rows as listing (listing.id)}
		<article>
			<div><h2>{t.making.wantOne}</h2><p>{wants(listing)}</p><div class="things">{#each listing.options.flat() as item, i (i)}<Item {item} count={item.count} />{/each}</div></div>
			<div><h2>{t.youGive}</h2><p>{listing.givesTroco ? t.yourList : namesOf(listing.give, t.and)}</p><div class="things">{#each listing.give as item (rowKey(item))}<Item {item} count={item.count} />{/each}</div></div>
			<div class="foot">
				<span>{fill(plural(locale, t.expires, days(listing)), { count: num(days(listing)) })}</span>
				<button class="link" disabled={act.busy} onclick={() => { removing = listing.id; dialog?.showModal(); }}>{t.remove}</button>
			</div>
		</article>
	{:else}
		<p>{t.noListings}</p>
		<a class="btn pink" href={localized('/beta/mercado/anunciar', locale)}>{t.announce}</a>
	{/each}
</section>

<dialog bind:this={dialog} aria-labelledby="remove">
	<h2 id="remove">{t.removeTitle}</h2>
	<p>{t.removeText}</p>
	<div class="row">
		<button class="btn red" onclick={remove}>{t.remove}</button>
		<button class="link" onclick={() => dialog?.close()}>{t.cancel}</button>
	</div>
</dialog>

<style>
	section {
		padding: 1.5rem var(--gut) 3rem;
	}
	article {
		display: grid;
		grid-template-columns: 1fr 1fr auto;
		gap: 1rem 2rem;
		padding: 1.5rem 0;
	}
	article + article {
		border-top: 3px solid var(--fg);
	}
	article h2 {
		font-size: 1.3rem;
	}
	article p {
		overflow-wrap: anywhere;
	}
	.things {
		display: flex;
		flex-wrap: wrap;
		gap: 0.8rem;
		margin-top: 0.8rem;
	}
	.things > :global(.item) {
		width: 5.5rem;
	}
	.foot {
		display: grid;
		justify-items: end;
		align-content: start;
		font-weight: 600;
	}
	section > .btn {
		margin-top: 1rem;
	}
	dialog p {
		margin-top: 0.8rem;
	}
	@media (max-width: 820px) {
		article {
			grid-template-columns: 1fr;
		}
		.foot {
			display: flex;
			align-items: center;
			justify-content: space-between;
		}
	}
</style>
