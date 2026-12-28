<script lang="ts">
	import { assetUrl } from '$lib/app/assets';
	import { Actions, ActionsGroup, ActionsButton, ActionsLabel } from 'konsta/svelte';
	import { telegramTrpc } from '$lib/trpc/telegramClient';
	import { toast } from '$lib/stores/toast.svelte';
	import { emojiOf, kindOf, shapeOf, type WishItem } from '$lib/app/shelf.svelte';
	import { findTrade, market } from '$lib/app/market.svelte';
	import { t } from '$lib/app/texts';

	let {
		card,
		onClose,
		onChanged,
		onFailed,
		onTakeOut,
	}: {
		card: WishItem | undefined;
		onClose: () => void;
		// saved: once the server has it, for whoever reads the list again
		onChanged?: (card: WishItem, onWishlist: boolean, saved: Promise<unknown>) => void;
		onFailed?: () => void;
		// from a pasta of theirs
		onTakeOut?: (card: WishItem) => void;
	} = $props();

	let onWishlist = $state(false);

	$effect(() => {
		const shown = card;
		onWishlist = false;
		if (!shown) return;
		telegramTrpc.telegram[kindOf(shown)].status.query({ id: shown.id })
			.then((status) => { if (card === shown) onWishlist = status.onWishlist; })
			.catch(() => {});
	});

	function toggle() {
		if (!card) return;
		const targetCard = card;
		const next = !onWishlist;
		onClose();
		const { wishlistAdd, wishlistRemove } = telegramTrpc.telegram[kindOf(targetCard)];
		const saved = (next ? wishlistAdd : wishlistRemove).mutate({ id: targetCard.id });
		onChanged?.(targetCard, next, saved);
		saved.catch(() => {
			toast.error(t.cards.wishFailed);
			onFailed?.();
		});
	}
</script>

<Actions opened={!!card} onBackdropClick={onClose}>
	<ActionsGroup>
		<ActionsLabel class="h-30 w-full">
			{#if card}
				<div class="flex flex-col items-center justify-center gap-2 h-full w-full">
					{#if card.imageUrl}
						<img src={assetUrl(card.imageUrl)} alt={card.name} class="ios:rounded-lg material:rounded {shapeOf(card)} w-15 object-cover" />
					{/if}
					<span>{emojiOf(card)} {card.name}{card.artistName ? ` · ${card.artistName}` : ''}</span>
				</div>
			{/if}
		</ActionsLabel>
		<ActionsButton onClick={toggle}>
			{onWishlist ? t.cards.removeWish : t.cards.addWish}
		</ActionsButton>
		{#if onTakeOut}<ActionsButton colors={{ textIos: 'text-red-500', textMaterial: 'text-red-500' }} onClick={() => { const item = card!; onClose(); onTakeOut(item); }}>{t.folders.takeOut}</ActionsButton>{/if}
		{#if market.enabled && card}<ActionsButton onClick={() => { const item = card!; onClose(); findTrade(item); }}>{t.market.find}</ActionsButton>{/if}
	</ActionsGroup>
	<ActionsGroup>
		<ActionsButton onClick={onClose}>{t.common.cancel}</ActionsButton>
	</ActionsGroup>
</Actions>
