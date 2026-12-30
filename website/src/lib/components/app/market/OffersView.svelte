<script lang="ts">
	import { untrack } from 'svelte';
	import { Page, Navbar, NavbarBackLink, SegmentedButton, Button, Block, Preloader, Dialog, DialogButton } from 'konsta/svelte';
	import { telegramTrpc } from '#lib/trpc/telegramClient.ts';
	import { toast } from '#lib/stores/toast.svelte.ts';
	import { createPaginatedList } from '#lib/paginatedList.svelte.ts';
	import { namesOf, refusal, type Screen, type Trades } from '#lib/app/market.svelte.ts';
	import { fill, t } from '#lib/app/texts.ts';
	import Segments from '../Segments.svelte';
	import InfiniteScrollSentinel from '../InfiniteScrollSentinel.svelte';
	import LoadError from '../LoadError.svelte';
	import TradeSides from './TradeSides.svelte';

	type Offer = Trades['offers']['rows'][number];

	let { onBack, onOpen }: { onBack: () => void; onOpen: (screen: Screen) => void } = $props();

	let box = $state<'received' | 'sent'>('received');
	let busy = $state<number>();
	let confirming = $state<Offer>();

	const offers = createPaginatedList<Offer, { rows: Offer[]; total: number }>((offset) => telegramTrpc.telegram.trades.offers.query({ box, offset }), (row) => row.id);
	$effect(() => {
		box;
		untrack(offers.reset);
	});

	const sideOf = (items: Offer['from']) => ({ items, label: namesOf(items) });

	async function run(offer: Offer, work: () => Promise<{ ok: boolean; text: string }>) {
		busy = offer.id;
		try {
			const { ok, text } = await work();
			(ok ? toast.success : toast.error)(text);
		} catch {
			toast.error(t.market.failed);
		} finally {
			busy = undefined;
			offers.reset();
		}
	}
	const answer = (offer: Offer, accept: boolean) => run(offer, async () => {
		const result = await telegramTrpc.telegram.trades.answer.mutate({ offerId: offer.id, accept });
		if (!result.ok) return { ok: false, text: refusal(result.reason) };
		if (result.sent) return { ok: true, text: fill(t.market.sent, { name: offer.otherName }) };
		return { ok: true, text: accept ? fill(t.market.traded, { items: namesOf(offer.from) }) : t.market.declinedToast };
	});
	// only a real offer trades right away, saying yes to the bot's suggestion still waits for the other player
	const accept = (offer: Offer) => (offer.kind === 'match' ? answer(offer, true) : (confirming = offer));
	function confirm() {
		const offer = confirming!;
		confirming = undefined;
		answer(offer, true);
	}
	const cancel = (offer: Offer) => run(offer, async () => {
		const ok = await telegramTrpc.telegram.trades.cancel.mutate({ offerId: offer.id });
		return { ok, text: ok ? t.market.status.cancelled : refusal('gone') };
	});
</script>

<Page class="pb-safe-24">
	<Navbar title={t.market.offers}>
		{#snippet left()}<NavbarBackLink onclick={onBack} />{/snippet}
	</Navbar>
	<div class="p-4 pb-0">
		<Segments>
			<SegmentedButton active={box === 'received'} onClick={() => (box = 'received')}>{t.market.received}</SegmentedButton>
			<SegmentedButton active={box === 'sent'} onClick={() => (box = 'sent')}>{t.market.sentBox}</SegmentedButton>
		</Segments>
	</div>

	{#if offers.resetLoading}
		<div class="flex justify-center p-8"><Preloader /></div>
	{:else if offers.error && offers.items.length === 0}
		<LoadError onRetry={offers.reset} />
	{:else if offers.items.length === 0}
		<Block class="text-center text-black/55 dark:text-white/55">{box === 'received' ? t.market.noReceived : t.market.noSent}</Block>
	{:else}
		{#each offers.items as offer (offer.id)}
			{@const [mine, theirs] = box === 'received' ? [offer.to, offer.from] : [offer.from, offer.to]}
			<div class="px-4 pt-4">
				<div class="flex items-baseline justify-between gap-3 px-1 pb-1">
					<span class="truncate font-semibold text-black dark:text-white">{offer.otherName}</span>
					<span class="shrink-0 text-sm text-black/55 dark:text-white/55">{t.market.status[offer.status]}</span>
				</div>
				<TradeSides give={sideOf(mine)} receive={sideOf(theirs)} />
				{#if offer.status === 'waiting'}
					<div class="flex gap-2 pt-2">
						{#if box === 'received'}
							<Button rounded class="w-auto! flex-auto px-3!" disabled={busy !== undefined} onClick={() => accept(offer)}>{offer.kind === 'match' ? t.market.wantIt : t.market.accept}</Button>
							<Button rounded class="w-auto! flex-auto px-3!" tonal disabled={busy !== undefined} onClick={() => answer(offer, false)}>{t.market.decline}</Button>
							<Button rounded class="w-auto! flex-auto px-3!" tonal disabled={busy !== undefined} onClick={() => onOpen({ name: 'trade', offerId: offer.id })}>{t.market.counter}</Button>
						{:else}
							<Button rounded class="w-auto! flex-auto px-3!" tonal disabled={busy !== undefined} onClick={() => cancel(offer)}>{t.market.cancelOffer}</Button>
						{/if}
					</div>
				{/if}
			</div>
		{/each}
		<InfiniteScrollSentinel list={offers} />
	{/if}
</Page>

<Dialog opened={!!confirming} onBackdropClick={() => (confirming = undefined)}>
	{#snippet title()}{t.market.confirmTitle}{/snippet}
	{#if confirming}{fill(t.market.confirmText, { given: namesOf(confirming.to), picked: namesOf(confirming.from) })}{/if}
	{#snippet buttons()}
		<DialogButton onClick={() => (confirming = undefined)}>{t.common.cancel}</DialogButton>
		<DialogButton strong onClick={confirm}>{t.common.confirm}</DialogButton>
	{/snippet}
</Dialog>
