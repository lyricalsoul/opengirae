<script lang="ts">
	import { Page, Navbar, NavbarBackLink, Searchbar, SegmentedButton, BlockTitle, Block, List, ListItem, Preloader, Dialog, DialogButton } from 'konsta/svelte';
	import { CheckmarkCircleFill } from 'framework7-icons/svelte';
	import { MAX_ITEMS_PER_TRADE_SIDE } from '@girae/database/constants';
	import { sameItems, settlesAtOnce } from '@girae/database/tradeRules';
	import { telegramTrpc } from '$lib/trpc/telegramClient';
	import { toast } from '$lib/stores/toast.svelte';
	import { debounced } from '$lib/debounced.svelte';
	import { isSame, namesOf, refusal, toItem, type Chosen, type Pickable, type Screen, type Trades } from '$lib/app/market.svelte';
	import { fill, num, t } from '$lib/app/texts';
	import Segments from '../Segments.svelte';
	import LoadError from '../LoadError.svelte';
	import ActionBar from './ActionBar.svelte';
	import CopySteppers from './CopySteppers.svelte';
	import ItemGrid from './ItemGrid.svelte';
	import TradeSides from './TradeSides.svelte';

	let { target, onBack, onDone }: { target: Extract<Screen, { name: 'trade' }>; onBack: () => void; onDone: () => void } = $props();

	let trade = $state<Trades['trade']>();
	let failed = $state(false);
	let side = $state<'give' | 'receive'>('give');
	let given = $state<Chosen[]>([]);
	let picked = $state<Chosen[]>([]);
	// which of the two lists of each side is open
	let onlyWanted = $state({ give: true, receive: true });
	let totals = $state<{ receive?: number; receiveAll?: number }>({});
	let query = $state('');
	const search = debounced(() => query.trim());
	let busy = $state(false);
	let confirming = $state(false);

	const asChosen = (items: Trades['listings'][number]['give']): Chosen[] => items.map((i) => ({ ...i, owned: i.count }));

	async function load() {
		failed = false;
		trade = undefined;
		try {
			const result = await telegramTrpc.telegram.trades.trade.query({ partnerId: target.partnerId, listingId: target.listingId, offerId: target.offerId });
			if (result?.offer) {
				given = result.offer.mine;
				picked = asChosen(result.offer.theirs);
			} else {
				const { listing } = result ?? {};
				const mine = listing?.options.filter((option) => option.every((i) => i.owned >= i.count)) ?? [];
				if (listing && !listing.wantsWishlist && mine.length === 1) given = mine[0]!;
				picked = listing?.give ? asChosen(listing.give) : target.want ? [target.want] : [];
			}
			side = given.length === 0 ? 'give' : 'receive';
			trade = result;
		} catch {
			failed = true;
		}
	}
	load();

	const partner = $derived(trade?.partner);
	const listing = $derived(trade?.listing);
	const offer = $derived(trade?.offer);

	const wishes = $derived(listing?.wantsWishlist ? given.filter((i) => i.wished) : []);
	const asked = $derived(!!listing && (listing.options.some((o) => sameItems(o, given)) || (given.length === 1 && given[0]!.count === 1 && wishes.length === 1)));
	const complete = $derived(given.length > 0 && picked.length > 0);
	const atOnce = $derived(!!listing && complete && settlesAtOnce({ gives: listing.give, options: listing.options, wishlist: wishes }, given, picked));
	const isTheirOffer = $derived(!!offer && sameItems(offer.mine, given) && sameItems(offer.theirs, picked));
	const rarest = $derived(Math.min(...given.map((i) => i.weight)));
	const copiesIn = (items: Chosen[]) => items.reduce((sum, i) => sum + i.count, 0);

	const note = $derived.by(() => {
		if (!partner || !complete || atOnce || isTheirOffer) return '';
		const { name } = partner;
		if (copiesIn(picked) > copiesIn(given)) return fill(t.market.whyMore, { picked: copiesIn(picked), given: copiesIn(given), name });
		if (asked && picked.some((i) => i.weight < rarest)) return fill(t.market.whyRarer, { name });
		return fill(t.market.needsYes, { name });
	});

	const action = $derived(!complete
		? side === 'give' ? t.market.chooseReceive : t.market.chooseGive
		: isTheirOffer ? t.market.accept : atOnce ? t.market.tradeNow : offer ? t.market.sendCounter : t.market.sendOffer);

	const listOf = (which: 'give' | 'receive') => (which === 'give' ? given : picked);
	function set(which: 'give' | 'receive', items: Chosen[]) {
		if (which === 'give') given = items;
		else picked = items;
	}

	function toggle(item: Pickable) {
		const now = listOf(side);
		if (now.some((c) => isSame(c, item))) return set(side, now.filter((c) => !isSame(c, item)));
		if (now.length >= MAX_ITEMS_PER_TRADE_SIDE) return toast.error(fill(t.market.maxPerSide, { max: MAX_ITEMS_PER_TRADE_SIDE }));
		set(side, [...now, { ...item, count: 1 }]);
	}

	function show(next: 'give' | 'receive') {
		side = next;
		query = '';
	}

	function press() {
		if (!complete) show(side === 'give' ? 'receive' : 'give');
		else if (atOnce || isTheirOffer) confirming = true;
		else send();
	}

	async function run(work: () => Promise<{ ok: true } | { ok: false; reason: Parameters<typeof refusal>[0] }>, done: string) {
		busy = true;
		confirming = false;
		try {
			const result = await work();
			if (result.ok) {
				toast.success(done);
				onDone();
				return;
			}
			toast.error(refusal(result.reason));
			if (result.reason === 'gone') onDone();
			else if (result.reason === 'needs_approval') load();
		} catch {
			toast.error(t.market.failed);
		} finally {
			busy = false;
		}
	}

	const sides = () => ({ given: given.map(toItem), picked: picked.map(toItem) });
	const settle = () => run(
		() => (isTheirOffer ? telegramTrpc.telegram.trades.answer.mutate({ offerId: offer!.id, accept: true }) : telegramTrpc.telegram.trades.accept.mutate({ listingId: listing!.id, ...sides() })),
		fill(t.market.traded, { items: namesOf(picked) }),
	);
	const send = () => run(
		() => telegramTrpc.telegram.trades.send.mutate({ toUserId: partner!.id, listingId: offer ? undefined : listing?.id, previousOfferId: offer?.id, ...sides() }),
		fill(t.market.sent, { name: partner!.name }),
	);
</script>

{#snippet searchbar()}
	<div class="px-4 pt-3"><Searchbar value={query} onInput={(e: Event) => (query = (e.target as HTMLInputElement).value)} onClear={() => (query = '')} placeholder={t.common.search} /></div>
{/snippet}

<Page class="pb-safe-40">
	<Navbar title={partner ? fill(t.market.tradeWith, { name: partner.name }) : t.market.title}>
		{#snippet left()}<NavbarBackLink onclick={onBack} />{/snippet}
	</Navbar>

	{#if failed}
		<LoadError onRetry={load} />
	{:else if trade === undefined}
		<div class="flex justify-center p-8"><Preloader /></div>
	{:else if !partner}
		<Block class="text-center text-black/55 dark:text-white/55">{t.market.notFound}</Block>
	{:else}
		<div class="p-4 pb-0">
			<TradeSides
				give={{ items: given, label: given.length ? namesOf(given) : t.market.pickBelow }}
				receive={{ items: picked, label: picked.length ? namesOf(picked) : t.market.pickBelow }}
				active={side}
				onSide={show}
			/>
		</div>
		<CopySteppers chosen={listOf(side)} onCount={(item, count) => set(side, listOf(side).map((c) => (isSame(c, item) ? { ...c, count } : c)))} />

		{#if side === 'give'}
			<Segments class="mx-4! mt-4 w-auto!">
				<SegmentedButton active={onlyWanted.give} onClick={() => (onlyWanted.give = true)}><span class="truncate">{fill(t.market.theyWant, { name: partner.name })}</span></SegmentedButton>
				<SegmentedButton active={!onlyWanted.give} onClick={() => (onlyWanted.give = false)}>{t.market.yourList}</SegmentedButton>
			</Segments>
			{#if onlyWanted.give}
				{#if listing?.options.length}
					<List strong inset class="my-4!">
						{#each listing.options as option, i (i)}
							{@const missing = option.filter((item) => item.owned < item.count)}
							<ListItem
								link={missing.length === 0}
								chevron={false}
								title={namesOf(option)}
								subtitle={missing.length ? fill(t.market.youLack, { name: namesOf(missing) }) : option.length > 1 ? fill(t.market.together, { count: option.length }) : ''}
								onClick={missing.length ? undefined : () => (given = option)}
							>
								{#snippet after()}{#if sameItems(option, given)}<CheckmarkCircleFill class="text-primary h-6 w-6" />{/if}{/snippet}
							</ListItem>
						{/each}
					</List>
				{/if}
				{#if !listing || listing.wantsWishlist}
					<BlockTitle>{fill(t.market.theirWishlist, { name: partner.name })}</BlockTitle>
					<ItemGrid list="mine" {partner} onlyWished chosen={given} empty={fill(t.market.nothingTheyWant, { name: partner.name })} onPick={toggle} />
				{/if}
			{:else}
				{@render searchbar()}
				<ItemGrid list="mine" {partner} query={search.current} chosen={given} empty={search.current ? t.common.nothingFound : t.market.emptyTroco} onPick={toggle} />
			{/if}
		{:else}
			<Segments class="mx-4! mt-4 w-auto!">
				<SegmentedButton active={onlyWanted.receive} onClick={() => (onlyWanted.receive = true)}>{fill(t.market.inYourWishlist, { count: totals.receive === undefined ? '…' : num(totals.receive) })}</SegmentedButton>
				<SegmentedButton active={!onlyWanted.receive} onClick={() => (onlyWanted.receive = false)}>{fill(t.market.all, { count: totals.receiveAll === undefined ? '…' : num(totals.receiveAll) })}</SegmentedButton>
			</Segments>
			<!-- both stay on the page, because each one also says how many it has -->
			<div hidden={!onlyWanted.receive}>
				<ItemGrid list="theirs" {partner} onlyWished chosen={picked} empty={fill(t.market.noneWished, { name: partner.name })} onPick={toggle} onTotal={(n) => (totals.receive = n)} />
			</div>
			<div hidden={onlyWanted.receive}>
				{@render searchbar()}
				<ItemGrid list="theirs" {partner} fits={asked && !listing?.give ? rarest : undefined} query={search.current} chosen={picked} onPick={toggle} onTotal={(n) => (totals.receiveAll = n)} />
			</div>
		{/if}
	{/if}
</Page>

{#if partner}
	{#if complete || listOf(side).length > 0}<ActionBar label={action} {note} {busy} onClick={press} />{/if}
	<Dialog opened={confirming} onBackdropClick={() => (confirming = false)}>
		{#snippet title()}{t.market.confirmTitle}{/snippet}
		{fill(t.market.confirmText, { given: namesOf(given), picked: namesOf(picked) })}
		{#snippet buttons()}
			<DialogButton onClick={() => (confirming = false)}>{t.common.cancel}</DialogButton>
			<DialogButton strong onClick={settle}>{t.common.confirm}</DialogButton>
		{/snippet}
	</Dialog>
{/if}
