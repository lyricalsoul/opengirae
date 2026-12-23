<script lang="ts">
	import { Actions, ActionsGroup, ActionsButton, ActionsLabel } from 'konsta/svelte';
	import { telegramTrpc } from '$lib/trpc/telegramClient';
	import { toast } from '$lib/stores/toast.svelte';
	import DiscardConfirmDialog from './DiscardConfirmDialog.svelte';

	type Card = { id: number; name: string; imageUrl: string | null; rarityEmoji: string; rarityName: string; ownedCount: number; tradable: boolean };

	let {
		card,
		readOnly = false,
		onClose,
		onDiscarded,
	}: {
		card: Card | undefined;
		readOnly?: boolean;
		onClose: () => void;
		onDiscarded: (cardId: number, coinsAwarded: number, remainingCount: number) => void;
	} = $props();

	let confirmOpen = $state(false);
	let discarding = $state(false);
	let favoriteCardId = $state<number | null>(null);
	let onWishlist = $state(false);
	// mirrors card.tradable at fetch time, kept separate since toggleTradable below mutates it locally for instant UI feedback.
	let ownTradableToggle = $state(false);

	let owned = $derived(!!card && card.ownedCount > 0);

	$effect(() => {
		if (!card || readOnly) return;
		const cardId = card.id;
		const { myFavoriteCardId, wishlistStatus, tradableStatus } = telegramTrpc.telegram.cards;
		onWishlist = false;
		ownTradableToggle = card.tradable;
		// a slow answer about the previous card must not relabel this one's buttons
		const ifCurrent = <T,>(set: (value: T) => void) => (value: T) => { if (card?.id === cardId) set(value); };
		myFavoriteCardId.query().then((id) => (favoriteCardId = id)).catch(() => {});
		wishlistStatus.query({ cardId }).then(ifCurrent((status) => (onWishlist = status))).catch(() => {});
		if (card.ownedCount > 0) tradableStatus.query({ cardId }).then(ifCurrent((status) => (ownTradableToggle = status))).catch(() => {});
	});

	const saveFailed = () => toast.error('Não deu pra salvar. Tenta de novo.');

	async function copyId() {
		if (!card) return;
		const id = String(card.id);
		onClose();
		await navigator.clipboard.writeText(id).catch(() => toast.error(`Não deu pra copiar. O ID é ${id}.`));
	}

	function setFavorite() {
		if (!card || card.id === favoriteCardId) return;
		const cardId = card.id;
		onClose();
		telegramTrpc.telegram.cards.setFavorite.mutate({ cardId }).catch(saveFailed);
	}

	function toggleWishlist() {
		if (!card) return;
		const cardId = card.id;
		const next = !onWishlist;
		onClose();
		const { wishlistAdd, wishlistRemove } = telegramTrpc.telegram.cards;
		(next ? wishlistAdd : wishlistRemove).mutate({ cardId }).catch(saveFailed);
	}

	function toggleTradable() {
		if (!card) return;
		const cardId = card.id;
		const next = !ownTradableToggle;
		onClose();
		telegramTrpc.telegram.cards.setTradable.mutate({ cardId, tradable: next }).catch(saveFailed);
	}

	async function discard(selections: { cardId: number; quantity: number }[]) {
		const selection = selections[0];
		if (!selection) return;
		discarding = true;
		try {
			const result = await telegramTrpc.telegram.cards.discard.mutate(selection);
			if (result) onDiscarded(selection.cardId, result.coinsAwarded, result.remainingCount);
			else toast.error('Você não tem mais essa quantidade desse card.');
		} catch {
			toast.error('Não deu pra confirmar. Confere seus cards antes de tentar de novo.');
		} finally {
			discarding = false;
			confirmOpen = false;
			onClose();
		}
	}
</script>

<Actions opened={!!card} onBackdropClick={onClose}>
	<ActionsGroup>
		<ActionsLabel class="h-30 w-full">
			{#if card}
				<div class="flex flex-col items-center justify-center gap-2 h-full w-full">
					{#if card.imageUrl}
						<div class="relative">
							<img src={card.imageUrl} alt={card.name} class="ios:rounded-lg material:rounded aspect-[3/4] w-15 object-cover {readOnly && !card.tradable ? 'grayscale opacity-60' : ''}" />
							{#if !card.tradable}
								<span class="absolute -top-1 -right-1 text-xs" title="Não tradeable">🚫</span>
							{/if}
						</div>
					{/if}
					<span>{card.rarityEmoji} {card.name}</span>
				</div>
			{/if}
		</ActionsLabel>
		<ActionsButton onClick={copyId}>Copiar ID do card</ActionsButton>
		{#if !readOnly}
			<ActionsButton onClick={toggleWishlist}>
				{onWishlist ? 'Remover da lista de desejos' : 'Adicionar à lista de desejos'}
			</ActionsButton>
			{#if owned}
				<ActionsButton onClick={setFavorite}>
					{card && card.id === favoriteCardId ? 'Carta favorita atual' : 'Marcar como favorita'}
				</ActionsButton>
				<ActionsButton onClick={toggleTradable}>
					{ownTradableToggle ? 'Marcar como não trocável' : 'Marcar como trocável'}
				</ActionsButton>
				<ActionsButton onClick={() => (confirmOpen = true)} colors={{ textIos: 'text-red-500', textMaterial: 'text-red-500' }}>Deletar card</ActionsButton>
			{/if}
		{/if}
	</ActionsGroup>
	<ActionsGroup>
		<ActionsButton onClick={onClose}>Cancelar</ActionsButton>
	</ActionsGroup>
</Actions>

<DiscardConfirmDialog
	opened={confirmOpen}
	cards={card ? [card] : []}
	confirming={discarding}
	onConfirm={discard}
	onCancel={() => (confirmOpen = false)}
/>
