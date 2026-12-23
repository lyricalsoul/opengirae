<script lang="ts">
	import { bgImage } from '$lib/css';
	import { Sheet, BlockTitle, Block, Button, Preloader, Dialog, DialogButton } from 'konsta/svelte';
	import { telegramTrpc } from '$lib/trpc/telegramClient';
	import { fill, num, t } from '$lib/app/texts';

	type StorefrontCard = { id: number; name: string; imageUrl: string | null; rarityName: string; rarityEmoji: string; subcategoryName: string | null; subcategoryEmoji: string | null; price: number; alreadyBought: boolean };

	let {
		card,
		balance,
		onBack,
		onChanged,
	}: {
		card: StorefrontCard | undefined;
		balance: number;
		onBack: () => void;
		onChanged: () => void;
	} = $props();

	let purchasing = $state(false);
	let purchaseError = $state<string | null>(null);
	let confirming = $state(false);

	let canAfford = $derived(!!card && balance >= card.price);

	async function buy() {
		if (!card) return;
		confirming = false;
		purchasing = true;
		purchaseError = null;
		try {
			const result = await telegramTrpc.telegram.storefront.buy.mutate({ cardId: card.id });
			if (!result.ok) {
				purchaseError = result.reason === 'insufficient_funds' ? t.common.notEnoughCoins : t.store.cardUnavailable;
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

<Sheet opened={!!card} onBackdropClick={onBack} class="ios:rounded-t-2xl material:rounded-t-xl">
	{#if card}
		<BlockTitle class="!justify-center !mb-4">{t.store.buyCard}</BlockTitle>
		<Block class="flex gap-4">
			{#if card.imageUrl}
				<div class="aspect-3/4 w-1/3 shrink-0 rounded-lg bg-cover bg-center" style={bgImage(card.imageUrl)}></div>
			{:else}
				<div class="flex aspect-3/4 w-1/3 shrink-0 items-center justify-center rounded-lg bg-black/5 dark:bg-white/10">
					<Preloader />
				</div>
			{/if}
			<div class="flex flex-1 flex-col">
				<p class="text-lg font-black text-black dark:text-white">{card.name} {card.rarityEmoji}</p>
				{#if card.subcategoryName}<p class="text-black/55 dark:text-white/55">{card.subcategoryEmoji} {card.subcategoryName}</p>{/if}

				{#if purchaseError}<p class="mt-2 text-red-500">{purchaseError}</p>{/if}

				<div class="flex-1"></div>

				{#if card.alreadyBought}
					<p class="text-black/55 dark:text-white/55">{t.store.alreadyBought}</p>
				{:else}
					<Button rounded disabled={!canAfford || purchasing} onClick={() => (confirming = true)}>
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
</Sheet>

<Dialog opened={confirming} onBackdropClick={() => (confirming = false)}>
	{#snippet title()}{t.common.confirmPurchase}{/snippet}
	{#if card}{fill(t.common.confirmBuy, { name: card.name, price: num(card.price) })}{/if}
	{#snippet buttons()}
		<DialogButton onClick={() => (confirming = false)}>{t.common.cancel}</DialogButton>
		<DialogButton strong onClick={buy}>{t.common.confirm}</DialogButton>
	{/snippet}
</Dialog>
