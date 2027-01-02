<script lang="ts">
	import { page } from '$app/state';
	import { AUCTION_DURATION_MS } from '@girae/database/auctionRules';
	import { fill, plural, type Locale } from '@girae/i18n';
	import { HTML_LANG, localized, type SiteTexts } from '#lib/i18n.ts';
	import { telegramTrpc } from '#lib/trpc/telegramClient.ts';
	import Item from './Item.svelte';
	import { deals, type Chosen } from './items.svelte';
	import { closePicker, openPicker } from './pick';
	import PickItems, { type Pickable, type Source } from './PickItems.svelte';
	import Workbench from './Workbench.svelte';

	let { left }: { left: number } = $props();
	const locale = $derived(page.data.locale as Locale);
	const site = $derived((page.data.site as SiteTexts).market);
	const t = $derived(site.auctions);
	const num = (n: number) => n.toLocaleString(HTML_LANG[locale]);
	const { auctions, cards } = telegramTrpc.telegram;

	const mine: Source['load'] = async (asked) => {
		const { rows, total } = await cards.mine.query({ ...asked, limit: 40 });
		return { rows: rows.map((c) => ({ cardId: c.id, entryId: null, name: c.name, imageUrl: c.imageUrl, rarityName: c.rarityName, owned: c.ownedCount })), total };
	};
	type Terms = Awaited<ReturnType<typeof auctions.previewTerms.query>>;
	let card = $state.raw<Chosen>();
	let about = $state.raw<{ terms: Terms; tradable: boolean }>();
	let failed = $state(false);
	const choose = async (item: Pickable) => {
		card = { ...item, count: 1 };
		about = undefined;
		failed = false;
		closePicker();
		const id = item.cardId!;
		try {
			const [terms, { tradable }] = await Promise.all([auctions.previewTerms.query({ cardId: id }), cards.status.query({ id })]);
			// another one was picked meanwhile
			if (card?.cardId === id) about = { terms, tradable };
		} catch {
			if (card?.cardId === id) failed = true;
		}
	};

	const act = deals(() => site.failed);
	const start = () => card && about && act.run(async () => {
		const { cardId, name } = card!;
		if (!about!.tradable) await cards.setTradable.mutate({ id: cardId!, tradable: true });
		const result = await auctions.create.mutate({ cardId: cardId! });
		return result.ok ? { said: fill(t.started, { name }), to: localized(`/beta/mercado/leiloes?ver=meus&leilao=${result.auction.id}`, locale) } : { said: t.refusals[result.reason] };
	});
</script>

<Workbench>
	{#snippet picker()}
		<PickItems title={t.which} search={t.searchMine} sources={[{ text: '', empty: t.noCards, load: mine }]} chosen={card ? [card] : []} ontoggle={choose} />
	{/snippet}
	<div class={{ lot: true, empty: !card }}>
		{#if card}
			<div class="photo-of"><Item item={card} /></div>
			<div class="facts">
				<h2>{card.name}</h2>
				<p>{fill(site.youHave, { count: num(card.owned) })}</p>
				<button class="link" onclick={openPicker}>{site.change}</button>
			</div>
		{:else}
			<h2>{t.which}</h2>
			<button class="btn choose" onclick={openPicker}>{site.choose}</button>
			<p class="hint">{t.pickOne}</p>
		{/if}
		{#if failed}<p class="rest" role="alert">{site.failed}</p>{/if}
		{#if about}
			<div class="rest">
				{#if about.terms}
					<dl>
						<dt>{t.startsAt}</dt><dd>{fill(t.coins, { count: num(about.terms.startingBid) })}</dd>
						<dt>{t.cap}</dt><dd>{fill(t.coins, { count: num(about.terms.capPrice) })}</dd>
						<dt>{t.lasts}</dt><dd>{fill(t.hours, { count: num(AUCTION_DURATION_MS / 3_600_000) })}</dd>
						<dt>{t.fee}</dt><dd>{about.terms.saleFeeRate.toLocaleString(HTML_LANG[locale], { style: 'percent' })}</dd>
					</dl>
					{#if left}
						{#if !about.tradable}<p>{t.locked}</p>{/if}
						<button class="btn pink" onclick={start} disabled={act.busy}>{about.tradable ? t.start : t.unlockAndStart}</button>
						<p>{fill(plural(locale, t.left, left), { count: num(left) })}</p>
					{:else}
						<p>{t.refusals.daily_limit}</p>
					{/if}
				{:else}
					<p>{t.cantSell}</p>
				{/if}
			</div>
		{/if}
	</div>
</Workbench>

<style>
	.lot {
		display: grid;
		grid-template-columns: minmax(0, 21rem) minmax(0, 1fr);
		grid-template-rows: 1fr 1.6fr;
		gap: 0 3rem;
		padding: 2.2rem 2.5rem;
		background: var(--yellow);
		color: var(--ink);
	}
	.empty {
		grid-template: none;
		align-content: center;
		justify-items: center;
		gap: 1rem;
		text-align: center;
	}
	.photo-of {
		grid-row: 1 / -1;
		align-self: center;
		rotate: -2deg;
	}
	.facts {
		align-self: end;
	}
	.facts .link,
	.choose {
		display: none;
	}
	h2 {
		font-size: 2.4rem;
		line-height: 1.05;
		overflow-wrap: anywhere;
	}
	p {
		font-weight: 600;
		font-size: 1.1rem;
	}
	dl {
		display: grid;
		grid-template-columns: auto auto;
		justify-content: start;
		gap: 0.35rem 2rem;
		margin: 1.3rem 0;
		font-weight: 600;
		font-size: 1.15rem;
	}
	dd {
		margin: 0;
		font-weight: 800;
	}
	.rest .btn {
		margin: 0.4rem 0 0.8rem;
	}
	@media (max-width: 1100px) {
		.lot:not(.empty) {
			grid-template-columns: minmax(0, 14rem) minmax(0, 1fr);
			gap: 0 1.6rem;
			padding: 1.6rem;
		}
	}
	@media (max-width: 820px) {
		.lot,
		.lot:not(.empty) {
			min-height: calc(var(--room) - 5rem);
			padding: 1.3rem 1.25rem;
		}
		.lot:not(.empty) {
			grid-template-columns: 9.5rem minmax(0, 1fr);
			grid-template-rows: auto 1fr;
			gap: 0 1.1rem;
		}
		.photo-of {
			grid-row: 1;
			align-self: start;
		}
		.facts {
			align-self: start;
		}
		.facts .link {
			display: block;
		}
		.choose {
			display: inline-flex;
		}
		.hint {
			display: none;
		}
		.rest {
			grid-column: 1 / -1;
		}
		h2 {
			font-size: 1.6rem;
		}
		dl {
			font-size: 1.05rem;
		}
	}
</style>
