<script lang="ts">
	import { Page, Navbar, NavbarBackLink, Link, Button, Block, Preloader, Dialog, DialogButton } from 'konsta/svelte';
	import { telegramTrpc } from '#lib/trpc/telegramClient.ts';
	import { toast } from '#lib/stores/toast.svelte.ts';
	import { joined, namesOf, type Screen, type Trades, rowKey } from '#lib/app/market.svelte.ts';
	import { fill, num, pick, t } from '#lib/app/texts.ts';
	import LoadError from '../LoadError.svelte';
	import TradeSides from './TradeSides.svelte';

	const DAY_MS = 86_400_000;

	let { onBack, onOpen }: { onBack: () => void; onOpen: (screen: Screen) => void } = $props();

	let listings = $state<Trades['listings']>();
	let shelf = $state<Trades['shelf']>();
	let failed = $state(false);
	let removing = $state<number>();

	async function load() {
		failed = false;
		try {
			const { trades } = telegramTrpc.telegram;
			[listings, shelf] = await Promise.all([trades.listings.query(), trades.shelf.query()]);
		} catch {
			failed = true;
		}
	}
	load();

	type Listing = Trades['listings'][number];
	const giveOf = (l: Listing) => (l.givesTroco
		? { items: shelf!.troco.items, label: `${t.market.troco}: ${fill(pick(t.market.itemCount, shelf!.troco.total ?? 0), { count: num(shelf!.troco.total ?? 0) })}` }
		: { items: l.give, label: namesOf(l.give) });
	const wantOf = (l: Listing) => ({
		items: l.options.length ? l.options.flat().filter((a, i, all) => all.findIndex((b) => rowKey(b) === rowKey(a)) === i).slice(0, 3) : shelf!.wishlist.items,
		label: joined([...(l.wantsWishlist ? [t.market.yourWishlist] : []), ...l.options.map(namesOf)], t.market.or),
	});
	const daysLeft = (expiresAt: string | Date) => Math.max(1, Math.ceil((new Date(expiresAt).getTime() - Date.now()) / DAY_MS));

	async function remove() {
		const listingId = removing!;
		removing = undefined;
		await telegramTrpc.telegram.trades.close.mutate({ listingId }).catch(() => toast.error(t.market.failed));
		load();
	}
</script>

<Page class="pb-safe-24">
	<Navbar title={t.market.listings}>
		{#snippet left()}<NavbarBackLink onclick={onBack} />{/snippet}
		{#snippet right()}<Link onClick={() => onOpen({ name: 'new' })}>{t.market.announce}</Link>{/snippet}
	</Navbar>

	{#if failed}
		<LoadError onRetry={load} />
	{:else if !listings || !shelf}
		<div class="flex justify-center p-8"><Preloader /></div>
	{:else if listings.length === 0}
		<Block class="text-center text-black/55 dark:text-white/55">
			<p class="mb-4">{t.market.noListings}</p>
			<Button rounded onClick={() => onOpen({ name: 'new' })}>{t.market.announce}</Button>
		</Block>
	{:else}
		{#each listings as listing (listing.id)}
			<div class="px-4 pt-4">
				<TradeSides give={giveOf(listing)} receive={wantOf(listing)} />
				<div class="flex items-center justify-between px-1 pt-2 text-sm text-black/55 dark:text-white/55">
					<span>{fill(pick(t.market.expires, daysLeft(listing.expiresAt)), { count: daysLeft(listing.expiresAt) })}</span>
					<Link onClick={() => (removing = listing.id)}>{t.market.remove}</Link>
				</div>
			</div>
		{/each}
	{/if}
</Page>

<Dialog opened={removing !== undefined} onBackdropClick={() => (removing = undefined)}>
	{#snippet title()}{t.market.removeTitle}{/snippet}
	{t.market.removeText}
	{#snippet buttons()}
		<DialogButton onClick={() => (removing = undefined)}>{t.common.cancel}</DialogButton>
		<DialogButton strong onClick={remove}>{t.market.remove}</DialogButton>
	{/snippet}
</Dialog>
