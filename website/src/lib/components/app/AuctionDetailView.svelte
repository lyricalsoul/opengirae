<script lang="ts">
	import { assetUrl } from '$lib/app/assets';
	import { Page, Navbar, Block, BlockTitle, Preloader, Button, Dialog, DialogButton } from 'konsta/svelte';
	import { telegramTrpc } from '$lib/trpc/telegramClient';
	import AuctionBalanceBadge from './AuctionBalanceBadge.svelte';
	import LoadError from './LoadError.svelte';
	import { bgImage } from '$lib/css';
	import { createClock } from '$lib/clock.svelte';
	import { formatTimeLeft, minimumBidFor, statusLabel } from '$lib/auction';
	import { coins, fill, num, t } from '$lib/app/texts';

	let { auctionId, onBack, onChanged }: { auctionId: number; onBack: () => void; onChanged: () => void } = $props();

	// see LeilaoTab.svelte's note - Date fields arrive as ISO strings over the wire.
	type Details = {
		auction: {
			id: number;
			startingBid: number;
			capPrice: number;
			currentBid: number | null;
			bidIncrement: number;
			overtimeIncrement: number;
			status: string;
			expiresAt: string;
		};
		cardName: string;
		cardImageUrl: string | null;
		rarityEmoji: string;
		sellerName: string;
		categoryName: string;
		categoryEmoji: string;
		bids: { id: number; bidderName: string; bidderAvatarUrl: string; amount: number }[];
	};

	let details = $state<Details | null>(null);
	let loading = $state(true);
	let loadFailed = $state(false);
	let bidding = $state(false);
	let customAmount = $state('');
	let pendingBidAmount = $state<number | null>(null);
	let error = $state<string | null>(null);
	let brokenAvatars = $state(new Set<number>());
	const clock = createClock();

	async function load() {
		loading = true;
		loadFailed = false;
		try {
			details = (await telegramTrpc.telegram.auctions.get.query({ id: auctionId })) as Details | null;
		} catch {
			loadFailed = true;
		} finally {
			loading = false;
		}
	}
	load();

	let msLeft = $derived(details ? new Date(details.auction.expiresAt).getTime() - clock.now : Infinity);
	let isUrgent = $derived(msLeft < 2 * 60 * 1000);
	let isWarning = $derived(msLeft >= 2 * 60 * 1000 && msLeft < 5 * 60 * 1000);

	// the exact rule placeBid enforces (@girae/database/auctionRules) - not a second copy of it
	function minimumBid(): number {
		return details ? minimumBidFor(details.auction, Date.now()) : 0;
	}

	function bidErrorMessage(reason: string): string {
		switch (reason) {
			case 'not_a_valid_step':
				return fill(t.auctions.wrongStep, { step: num(details?.auction.bidIncrement ?? 500) });
			case 'below_minimum':
				return fill(t.auctions.belowMinimum, { amount: num(minimumBid()) });
			case 'above_cap':
				return t.auctions.aboveCap;
			case 'self_bid':
				return t.auctions.ownAuction;
			case 'self_rebid':
				return t.auctions.alreadyLeading;
			case 'insufficient_coins':
				return t.auctions.notEnoughCoins;
			case 'not_active':
			case 'expired':
				return t.auctions.notActive;
			case 'auctions_disabled':
				return t.auctions.disabled;
			default:
				return t.auctions.bidRefused;
		}
	}

	function requestBid(amount: number) {
		if (!amount || amount <= 0) return;
		error = null;
		if (!Number.isInteger(amount) || amount % (details?.auction.bidIncrement ?? 500) !== 0) {
			error = bidErrorMessage('not_a_valid_step');
			return;
		}
		pendingBidAmount = amount;
	}

	async function confirmBid() {
		const amount = pendingBidAmount;
		if (amount === null) return;
		bidding = true;
		try {
			const result = await telegramTrpc.telegram.auctions.bid.mutate({ auctionId, amount });
			pendingBidAmount = null;
			if (result.ok) {
				customAmount = '';
				onChanged();
			}
			// a refused bid usually means someone else got in first, so the message needs the new minimum
			await load();
			if (!result.ok) error = bidErrorMessage(result.reason);
		} catch {
			// network/server failure: unlock the dialog instead of leaving it stuck on "bidding"
			pendingBidAmount = null;
			error = t.auctions.bidFailed;
		} finally {
			bidding = false;
		}
	}
</script>

<Page class="pb-safe-24">
	<Navbar title={t.auctions.title}>
		{#snippet left()}
			<button type="button" onclick={onBack} class="px-2 text-black dark:text-white">← {t.common.back}</button>
		{/snippet}
		{#snippet right()}
			<AuctionBalanceBadge />
		{/snippet}
	</Navbar>

	{#if loading}
		<div class="flex justify-center p-8"><Preloader /></div>
	{:else if loadFailed}
		<LoadError onRetry={load} />
	{:else if !details}
		<div class="p-8 text-center text-black/55 dark:text-white/55">{t.auctions.notFound}</div>
	{:else}
		<BlockTitle>{details.categoryEmoji} {details.categoryName}</BlockTitle>
		<Block class="flex gap-4">
			{#if details.cardImageUrl}
				<div class="aspect-3/4 w-1/3 shrink-0 rounded-lg bg-cover bg-center" style={bgImage(details.cardImageUrl)}></div>
			{:else}
				<div class="flex aspect-3/4 w-1/3 shrink-0 items-center justify-center rounded-lg bg-black/5 dark:bg-white/10">
					<Preloader />
				</div>
			{/if}
			<div class="flex flex-1 flex-col">
				<div class="flex items-center justify-between gap-2">
					<p class="text-lg text-black dark:text-white"><strong>{fill(t.auctions.one, { id: details.auction.id })}</strong></p>
					{#if details.auction.status === 'active'}
						<span
							class={`shrink-0 rounded-full px-3 py-1 text-sm font-semibold whitespace-nowrap ${
								isUrgent
									? 'bg-red-500/15 text-red-500'
									: isWarning
										? 'bg-yellow-500/15 text-yellow-600 dark:text-yellow-400'
										: 'bg-black/5 text-black/70 dark:bg-white/10 dark:text-white/70'
							}`}
						>
							⏳ {formatTimeLeft(details.auction.expiresAt, clock.now)}
						</span>
					{/if}
				</div>
				<p class="mt-1 text-xl font-black text-black dark:text-white">{details.rarityEmoji} {details.cardName}</p>
				<p class="mt-1 text-lg text-black/55 dark:text-white/55">{fill(t.auctions.seller, { name: details.sellerName })}</p>

				<div class="mt-auto flex flex-col gap-3 pt-4">
					<p class="text-lg text-black dark:text-white">
						{details.auction.currentBid !== null ? t.auctions.currentBid : t.auctions.startingBid}
						<strong>{coins(details.auction.currentBid ?? details.auction.startingBid)}</strong>
					</p>
					<p class="text-lg text-black dark:text-white">
						{t.auctions.cap} <strong>{coins(details.auction.capPrice)}</strong>
					</p>
				</div>
			</div>
		</Block>

		{#if error}<p class="px-4 text-red-500">{error}</p>{/if}

		{#if details.auction.status === 'active'}
			<Block>
				<Button rounded disabled={bidding} onClick={() => requestBid(minimumBid())}>
					{#if bidding}
						<Preloader colors={{ iconIos: 'text-white', iconMaterial: 'text-white' }} class="h-4 w-4" />
					{:else}
						{fill(t.auctions.minimumBid, { amount: num(minimumBid()) })}
					{/if}
				</Button>
			</Block>

			<Block class="mt-6">
				<input
					type="number"
					inputmode="numeric"
					step={details.auction.bidIncrement}
					min={minimumBid()}
					aria-label={t.auctions.amountLabel}
					placeholder={t.auctions.amount}
					value={customAmount}
					oninput={(e: Event) => (customAmount = (e.target as HTMLInputElement).value)}
					class="w-full rounded-lg border border-black/10 bg-black/5 px-4 py-3 text-center text-black outline-none placeholder:text-black/40 dark:border-white/15 dark:bg-white/10 dark:text-white dark:placeholder:text-white/40"
				/>
			</Block>

			<Block class="mt-3">
				<Button rounded disabled={bidding || !customAmount} onClick={() => requestBid(Number(customAmount))}>
					<span class="w-full text-center text-lg">{t.auctions.bid}</span>
				</Button>
			</Block>
		{:else}
			<Block>
				<p class="text-black/55 dark:text-white/55">{fill(t.auctions.over, { status: statusLabel(details.auction.status).toLowerCase() })}</p>
			</Block>
		{/if}

		{#if details.bids.length > 0}
			<BlockTitle>{t.auctions.lastBids}</BlockTitle>
			<div class="mt-3 flex flex-col gap-6 px-4">
				{#each details.bids as b, i (b.id)}
					<div class="flex items-center gap-4">
						<div class="relative shrink-0">
							{#if b.bidderAvatarUrl && !brokenAvatars.has(b.id)}
								<img
									src={assetUrl(b.bidderAvatarUrl)}
									alt=""
									class={`rounded-full object-cover ${i === 0 ? 'h-11 w-11' : 'h-8 w-8'}`}
									onerror={() => (brokenAvatars = new Set([...brokenAvatars, b.id]))}
								/>
							{:else}
								<div class={`flex items-center justify-center rounded-full bg-black/10 font-semibold text-black/60 dark:bg-white/15 dark:text-white/60 ${i === 0 ? 'h-11 w-11 text-base' : 'h-8 w-8 text-xs'}`}>
									{b.bidderName.slice(0, 2).toUpperCase()}
								</div>
							{/if}
							{#if i === 0}
								<span class="absolute -top-2.5 left-1/2 -translate-x-1/2 text-base leading-none drop-shadow-sm">👑</span>
							{/if}
						</div>
						<div class="min-w-0 flex-1">
							<div class={`truncate font-bold text-black dark:text-white ${i === 0 ? 'text-lg' : 'text-sm'}`}>{b.bidderName}</div>
						</div>
						<div class={`shrink-0 font-semibold text-black dark:text-white ${i === 0 ? 'text-lg' : 'text-sm'}`}>
							{coins(b.amount)}
						</div>
					</div>
				{/each}
			</div>
		{/if}
	{/if}
</Page>

<Dialog opened={pendingBidAmount !== null} onBackdropClick={bidding ? undefined : () => (pendingBidAmount = null)}>
	{#snippet title()}{t.auctions.confirmTitle}{/snippet}
	{fill(t.auctions.confirmText, { amount: num(pendingBidAmount ?? 0) })}
	{#snippet buttons()}
		<DialogButton disabled={bidding} onClick={() => (pendingBidAmount = null)}>{t.common.cancel}</DialogButton>
		<DialogButton strong disabled={bidding} onClick={confirmBid}>
			{#if bidding}<Preloader class="h-4 w-4" />{:else}{t.common.confirm}{/if}
		</DialogButton>
	{/snippet}
</Dialog>
