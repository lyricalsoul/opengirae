<script lang="ts">
	import { assetUrl } from '#lib/app/assets.ts';
	import { Page, Navbar, Link, List, ListItem, ListButton, BlockTitle, BlockFooter, Preloader } from 'konsta/svelte';
	import { MAX_LISTING_OPTIONS } from '@girae/database/tradeRules';
	import { telegramTrpc } from '#lib/trpc/telegramClient.ts';
	import { toast } from '#lib/stores/toast.svelte.ts';
	import { namesOf, refusal, rowKey, toItem, type Chosen, type Counted, type Trades } from '#lib/app/market.svelte.ts';
	import { shapeOf } from '#lib/app/shelf.svelte.ts';
	import { fill, num, pick, t } from '#lib/app/texts.ts';
	import LoadError from '../LoadError.svelte';
	import ActionBar from './ActionBar.svelte';
	import ItemPicker from './ItemPicker.svelte';

	let { want, onBack, onDone }: { want?: Chosen; onBack: () => void; onDone: () => void } = $props();

	let shelf = $state<Trades['shelf']>();
	let failed = $state(false);
	let wantsWishlist = $state(false);
	let options = $state<Chosen[][]>(want ? [[want]] : []);
	// empty means the whole troco list
	let give = $state<Chosen[]>([]);
	let picking = $state<'want' | 'give'>();
	let busy = $state(false);

	function load() {
		failed = false;
		telegramTrpc.telegram.trades.shelf.query().then((result) => (shelf = result)).catch(() => (failed = true));
	}
	load();

	const ready = $derived((wantsWishlist || options.length > 0) && (give.length > 0 || !!shelf?.troco.total));

	function onPicked(items: Chosen[]) {
		if (picking === 'give') give = items;
		else options = [...options, items];
		picking = undefined;
	}

	async function publish() {
		busy = true;
		try {
			const result = await telegramTrpc.telegram.trades.publish.mutate({ givesTroco: give.length === 0, wantsWishlist, give: give.map(toItem), options: options.map((o) => o.map(toItem)) });
			if (!result.ok) {
				toast.error(refusal(result.reason));
				return;
			}
			toast.success(result.matches ? fill(pick(t.market.publishedMatches, result.matches), { count: result.matches }) : t.market.published);
			onDone();
		} catch {
			toast.error(t.market.failed);
		} finally {
			busy = false;
		}
	}
</script>

{#snippet thumbs(items: Counted[])}
	<div class="flex w-20 items-center">
		{#each items as item, i (rowKey(item))}
			{#if item.imageUrl}<img src={assetUrl(item.imageUrl)} alt="" class="{shapeOf(item)} w-9 {i ? '-ml-4' : ''} shrink-0 rounded-md object-cover shadow" />{/if}
		{/each}
	</div>
{/snippet}

{#snippet removable(title: string, subtitle: string, items: Counted[], onRemove: () => void)}
	<ListItem {title} {subtitle}>
		{#snippet media()}{@render thumbs(items)}{/snippet}
		{#snippet after()}<Link onClick={onRemove}>{t.market.remove}</Link>{/snippet}
	</ListItem>
{/snippet}

<Page class="pb-safe-40">
	<Navbar title={t.market.newListing}>
		{#snippet left()}<Link onClick={onBack}>{t.common.cancel}</Link>{/snippet}
	</Navbar>

	{#if failed}
		<LoadError onRetry={load} />
	{:else if !shelf}
		<div class="flex justify-center p-8"><Preloader /></div>
	{:else}
		<BlockTitle>{t.market.youWantOne}</BlockTitle>
		<List strong inset>
			{#if wantsWishlist}
				{@render removable(t.market.yourWishlist, fill(pick(t.market.anyOf, shelf.wishlist.total ?? 0), { count: num(shelf.wishlist.total ?? 0) }), shelf.wishlist.items, () => (wantsWishlist = false))}
			{/if}
			{#each options as option (option)}
				{@render removable(namesOf(option), option.length > 1 ? fill(t.market.together, { count: option.length }) : '', option, () => (options = options.filter((o) => o !== option)))}
			{/each}
			{#if !wantsWishlist && shelf.wishlist.total}
				<ListButton onClick={() => (wantsWishlist = true)}>{t.market.addWishlist} ({num(shelf.wishlist.total)})</ListButton>
			{/if}
			{#if options.length < MAX_LISTING_OPTIONS}
				<ListButton onClick={() => (picking = 'want')}>{t.market.pickItems}</ListButton>
			{/if}
		</List>
		<BlockFooter>{wantsWishlist ? t.market.wishlistNote : t.market.optionsNote}</BlockFooter>

		<BlockTitle>{t.market.youGive}</BlockTitle>
		<List strong inset>
			{#if give.length > 0}
				{@render removable(namesOf(give), give.length > 1 ? fill(t.market.together, { count: give.length }) : '', give, () => (give = []))}
				<ListButton onClick={() => (give = [])}>{t.market.useTroco}</ListButton>
			{:else}
				<ListItem title={t.market.troco} subtitle={fill(pick(t.market.itemCount, shelf.troco.total ?? 0), { count: num(shelf.troco.total ?? 0) })}>
					{#snippet media()}{@render thumbs(shelf!.troco.items)}{/snippet}
				</ListItem>
				<ListButton onClick={() => (picking = 'give')}>{t.market.giveOnly}</ListButton>
			{/if}
		</List>
		<BlockFooter>{give.length > 0 ? t.market.fixedNote : shelf.troco.total ? t.market.trocoNote : t.market.emptyTroco}</BlockFooter>
	{/if}
</Page>

<ActionBar label={t.market.publish} disabled={!ready} {busy} onClick={publish} />
<ItemPicker {picking} onDone={onPicked} onClose={() => (picking = undefined)} />
