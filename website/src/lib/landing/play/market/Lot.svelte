<script lang="ts">
	import { onMount, tick } from 'svelte';
	import { refreshAll } from '$app/navigation';
	import { page } from '$app/state';
	import { computeMinimumBid, timeLeft } from '@girae/database/auctionRules';
	import { fill, type Locale } from '@girae/i18n';
	import { HTML_LANG, type SiteTexts } from '#lib/i18n.ts';
	import type { View } from '#lib/server/player/market.ts';
	import { telegramTrpc } from '#lib/trpc/telegramClient.ts';
	import Picture from '../Picture.svelte';
	import { deals } from './items.svelte';

	let { lot, coins, now }: { lot: NonNullable<View<'auctions'>['open']>; coins: number; now: number } = $props();
	const locale = $derived(page.data.locale as Locale);
	const site = $derived(page.data.site as SiteTexts);
	const t = $derived(site.market.auctions);
	const num = (n: number) => n.toLocaleString(HTML_LANG[locale]);

	const left = $derived(lot.expiresAt.getTime() - now);
	const running = $derived(lot.status === 'active' && left > 0);
	// the same rule the server checks the bid with
	const minimum = $derived(computeMinimumBid(lot.rules, new Date(now)));
	const cap = $derived(lot.rules.capPrice);
	const canBid = $derived(running && !lot.mine && lot.standing !== 'leading');
	const canBuy = $derived(canBid && coins >= cap);

	// someone else may bid while it's open
	onMount(() => {
		const timer = setInterval(() => { if (lot.status === 'active' && !document.hidden && !act.busy) void refreshAll(); }, 15_000);
		return () => clearInterval(timer);
	});

	const act = deals(() => site.market.failed);
	const { bid, cancel } = telegramTrpc.telegram.auctions;
	const refusal = (reason: keyof typeof t.refusals) => fill(t.refusals[reason] as '{step}', { step: num(lot.rules.bidIncrement) });
	let bidding = $state<HTMLDialogElement>();
	let cancelling = $state<HTMLDialogElement>();
	let typing = $state(false);
	let amount = $state<number | null>(0);
	const ask = async (value: number, type = false) => {
		typing = type;
		amount = value;
		await tick();
		bidding?.showModal();
	};
	const says = $derived(amount === cap ? fill(t.buy, { price: num(cap) }) : fill(t.bid, { amount: num(amount ?? 0) }));
	const place = (e: SubmitEvent) => {
		e.preventDefault();
		bidding?.close();
		const value = amount;
		if (!value) return;
		void act.run(async () => {
			const result = await bid.mutate({ auctionId: lot.id, amount: value });
			return { said: !result.ok ? refusal(result.reason) : result.settled ? t.bidWon : fill(t.bidDone, { amount: num(value) }) };
		});
	};
	const stop = () => {
		cancelling?.close();
		void act.run(async () => {
			const result = await cancel.mutate({ auctionId: lot.id });
			return { said: result.ok ? t.cancelled : refusal(result.reason) };
		});
	};
</script>

<div class="lot">
	<div class="photo-of"><Picture id={lot.cardId} name={lot.name} src={lot.imageUrl} rarity={lot.rarityName} /></div>
	<div class="facts">
		<h2>{lot.name}</h2>
		<p>{fill(t.seller, { name: lot.seller })}</p>
		<p class="price"><b>{num(lot.price)}</b> {lot.bids[0] ? fill(t.bidBy, { name: lot.bids[0].name }) : t.noBidYet}</p>
		<p>{lot.status !== 'active' ? t.status[lot.status] : running ? fill(t.endsIn, { time: timeLeft(left) }) : t.ending}</p>
		{#if running && !canBuy}<p>{fill(t.buyPrice, { price: num(cap) })}</p>{/if}
		{#if lot.standing}<p class="standing">{t[lot.standing]}</p>{/if}
	</div>
	<div class="doing">
		{#if running && lot.mine}
			<button class="btn red" onclick={() => cancelling?.showModal()} disabled={act.busy}>{t.cancel}</button>
		{:else if canBid}
			{#if coins >= minimum}
				{#if minimum < cap}<button class="btn pink" onclick={() => ask(minimum)} disabled={act.busy}>{fill(t.bid, { amount: num(minimum) })}</button>{/if}
				{#if canBuy}<button class="btn" onclick={() => ask(cap)} disabled={act.busy}>{fill(t.buy, { price: num(cap) })}</button>{/if}
				{#if minimum < cap}<button class="link" onclick={() => ask(minimum, true)} disabled={act.busy}>{t.other}</button>{/if}
			{:else}
				<p>{fill(t.missing, { coins: num(minimum - coins) })}</p>
			{/if}
		{/if}
	</div>
	{#if lot.bids.length}
		<div class="bids">
			<h3>{t.lastBids}</h3>
			<ol>{#each lot.bids as b (b.id)}<li><span>{b.name}</span><span>{num(b.amount)}</span></li>{/each}</ol>
		</div>
	{/if}
</div>

<dialog bind:this={bidding} aria-labelledby="bid">
	<form onsubmit={place}>
		<h2 id="bid">{typing ? t.confirmTitle : `${says}?`}</h2>
		{#if typing}<label>{t.amount}<input type="number" inputmode="numeric" min={minimum} max={cap} step={lot.rules.bidIncrement} required bind:value={amount} /></label>{/if}
		<p>{amount === cap ? t.buyText : t.confirmText}</p>
		<div class="row">
			<button class="btn pink">{typing ? t.confirmTitle : says}</button>
			<button class="link" type="button" onclick={() => bidding?.close()}>{site.market.cancel}</button>
		</div>
	</form>
</dialog>
<dialog bind:this={cancelling} aria-labelledby="stop">
	<h2 id="stop">{t.cancelTitle}</h2>
	<p>{t.cancelText}</p>
	<div class="row">
		<button class="btn red" onclick={stop}>{t.cancel}</button>
		<button class="link" onclick={() => cancelling?.close()}>{t.keep}</button>
	</div>
</dialog>

<style>
	.lot {
		display: grid;
		grid-template-columns: minmax(0, 21rem) minmax(0, 1fr);
		grid-template-rows: auto auto 1fr;
		column-gap: 3rem;
		align-items: start;
		padding: 2.2rem 2.5rem;
		background: var(--yellow);
		color: var(--ink);
	}
	.photo-of {
		grid-row: 1 / -1;
		rotate: -2deg;
	}
	.lot h2 {
		font-size: 2.4rem;
		line-height: 1.05;
		overflow-wrap: anywhere;
	}
	.lot p {
		font-weight: 600;
		font-size: 1.1rem;
	}
	.lot .price {
		margin: 1.1rem 0 0.2rem;
		font-weight: 700;
		line-height: 1.2;
	}
	.price b {
		font-weight: 900;
		font-size: 3rem;
		line-height: 1;
		letter-spacing: -0.03em;
	}
	.lot .standing {
		width: max-content;
		margin-top: 0.8rem;
		padding: 0.12rem 0.55rem;
		border-radius: 0.4rem;
		background: var(--ink);
		color: #fff;
		font-weight: 800;
	}
	.doing {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.7rem;
		margin: 1.3rem 0 1.5rem;
	}
	h3 {
		font-weight: 800;
		font-size: 1.2rem;
	}
	ol {
		max-width: 24rem;
		padding: 0;
		list-style: none;
		font-weight: 600;
		font-size: 1.1rem;
	}
	li {
		display: flex;
		justify-content: space-between;
		gap: 1rem;
		padding: 0.35rem 0;
		overflow-wrap: anywhere;
	}
	dialog p {
		margin-top: 0.8rem;
	}
	@media (max-width: 1100px) {
		.lot {
			grid-template-columns: minmax(0, 14rem) minmax(0, 1fr);
			column-gap: 1.6rem;
			padding: 1.6rem;
		}
	}
	@media (max-width: 820px) {
		.lot {
			grid-template-columns: 9.5rem minmax(0, 1fr);
			grid-template-rows: auto auto 1fr;
			column-gap: 1.1rem;
			padding: 1.3rem 1.25rem;
		}
		.photo-of {
			grid-row: 1;
		}
		.doing,
		.bids {
			grid-column: 1 / -1;
		}
		.lot h2 {
			font-size: 1.6rem;
		}
		.lot p {
			font-size: 1rem;
		}
		.price b {
			display: block;
			font-size: 1.9rem;
		}
		.doing {
			margin: 1.2rem 0 1.1rem;
		}
		.doing .btn {
			flex: 1 1 40%;
			justify-content: center;
			min-height: 3rem;
			padding: 0 0.5rem;
			font-size: 1.05rem;
		}
	}
</style>
