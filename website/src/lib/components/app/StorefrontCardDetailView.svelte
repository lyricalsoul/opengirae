<script lang="ts">
	import { bgImage } from '#lib/css.ts';
	import { Sheet, BlockTitle, Block, Button, Preloader, Dialog, DialogButton } from 'konsta/svelte';
	import { telegramTrpc } from '#lib/trpc/telegramClient.ts';
	import { shapeOf, type StorefrontItem } from '#lib/app/shelf.svelte.ts';
	import { fill, num, t } from '#lib/app/texts.ts';
	import { wide } from '#lib/app/wide.svelte.ts';
	import SidePanel from './SidePanel.svelte';

	let {
		card,
		balance,
		onBack,
		onChanged,
	}: {
		card: StorefrontItem | undefined;
		balance: number;
		onBack: () => void;
		onChanged: () => void;
	} = $props();

	let purchasing = $state(false);
	let purchaseError = $state<string | null>(null);
	let confirming = $state(false);

	let words = $derived(card?.type ? t.discoteca : t.store);
	let canAfford = $derived(!!card && balance >= card.price);

	async function buy() {
		if (!card) return;
		confirming = false;
		purchasing = true;
		purchaseError = null;
		try {
			const result = await telegramTrpc.telegram.storefront.buy.mutate(card.type ? { entryId: card.id } : { cardId: card.id });
			if (!result.ok) {
				purchaseError = result.reason === 'insufficient_funds' ? t.common.notEnoughCoins : words.cardUnavailable;
				return;
			}
			onChanged();
			onBack();
		} catch {
			purchaseError = t.common.purchaseFailed;
		} finally {
			purchasing = false;
		}
	}
</script>

{#snippet detail()}
	{#if card}
		<BlockTitle class="!justify-center !mb-4">{words.buyCard}</BlockTitle>
		<Block class="flex gap-4">
			{#if card.imageUrl}
				<div class="{shapeOf(card)} w-1/3 shrink-0 self-start rounded-lg bg-cover bg-center" style={bgImage(card.imageUrl)}></div>
			{:else}
				<div class="{shapeOf(card)} w-1/3 shrink-0 self-start rounded-lg bg-black/5 dark:bg-white/10"></div>
			{/if}
			<div class="flex flex-1 flex-col">
				<p class="text-lg font-black text-black dark:text-white">{card.name} {card.rarityEmoji}</p>
				{#if card.artistName}<p class="text-black/55 dark:text-white/55">{card.artistName}</p>{/if}
				{#if card.subcategoryName}<p class="text-black/55 dark:text-white/55">{card.subcategoryEmoji} {card.subcategoryName}</p>{/if}

				{#if purchaseError}<p class="mt-2 text-red-500">{purchaseError}</p>{/if}

				<div class="flex-1"></div>

				{#if card.alreadyBought}
					<p class="text-black/55 dark:text-white/55">{words.alreadyBought}</p>
				{:else}
					<Button rounded class="text-sm! whitespace-nowrap" disabled={!canAfford || purchasing} onClick={() => (confirming = true)}>
						{#if purchasing}
							<Preloader colors={{ iconIos: 'text-white', iconMaterial: 'text-white' }} class="h-4 w-4" />
						{:else}
							{fill(t.common.buyFor, { price: num(card.price) })}
						{/if}
					</Button>
				{/if}
			</div>
		</Block>
	{/if}
{/snippet}

{#if wide.current}
	{#if card}<SidePanel onClose={onBack}>{@render detail()}</SidePanel>{/if}
{:else}
	<Sheet opened={!!card} onBackdropClick={onBack} class="ios:rounded-t-2xl material:rounded-t-xl">{@render detail()}</Sheet>
{/if}

<Dialog opened={confirming} onBackdropClick={() => (confirming = false)}>
	{#snippet title()}{t.common.confirmPurchase}{/snippet}
	{#if card}{fill(t.common.confirmBuy, { name: card.name, price: num(card.price) })}{/if}
	{#snippet buttons()}
		<DialogButton onClick={() => (confirming = false)}>{t.common.cancel}</DialogButton>
		<DialogButton strong onClick={buy}>{t.common.confirm}</DialogButton>
	{/snippet}
</Dialog>
