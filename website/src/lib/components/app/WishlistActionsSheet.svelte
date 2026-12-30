<script lang="ts">
	import ItemActions, { type ItemAction } from './ItemActions.svelte';
	import { telegramTrpc } from '#lib/trpc/telegramClient.ts';
	import { toast } from '#lib/stores/toast.svelte.ts';
	import { kindOf, type WishItem } from '#lib/app/shelf.svelte.ts';
	import { findTrade, market } from '#lib/app/market.svelte.ts';
	import { t } from '#lib/app/texts.ts';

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

	const thenClose = (work: (item: WishItem) => void) => () => {
		const item = card!;
		onClose();
		work(item);
	};
	const actions = $derived.by(() => {
		const list: ItemAction[] = [{ label: onWishlist ? t.cards.removeWish : t.cards.addWish, onClick: toggle }];
		if (onTakeOut) list.push({ label: t.folders.takeOut, onClick: thenClose(onTakeOut), red: true });
		if (market.enabled) list.push({ label: t.market.find, onClick: thenClose(findTrade) });
		return list;
	});
</script>

<ItemActions item={card} {actions} {onClose} />
