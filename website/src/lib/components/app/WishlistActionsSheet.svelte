<script lang="ts">
	import { Actions, ActionsGroup, ActionsButton, ActionsLabel } from 'konsta/svelte';
	import { telegramTrpc } from '$lib/trpc/telegramClient';
	import { toast } from '$lib/stores/toast.svelte';

	type Card = { id: number; name: string; imageUrl: string | null; rarityEmoji: string; rarityName: string };

	let {
		card,
		onClose,
		onChanged,
		onFailed,
	}: {
		card: Card | undefined;
		onClose: () => void;
		onChanged: (card: Card, onWishlist: boolean) => void;
		onFailed: () => void;
	} = $props();

	let onWishlist = $state(false);

	$effect(() => {
		const cardId = card?.id;
		onWishlist = false;
		if (!cardId) return;
		telegramTrpc.telegram.cards.wishlistStatus.query({ cardId })
			.then((status) => { if (card?.id === cardId) onWishlist = status; })
			.catch(() => {});
	});

	function toggle() {
		if (!card) return;
		const targetCard = card;
		const next = !onWishlist;
		onClose();
		onChanged(targetCard, next);
		const { wishlistAdd, wishlistRemove } = telegramTrpc.telegram.cards;
		(next ? wishlistAdd : wishlistRemove).mutate({ cardId: targetCard.id }).catch(() => {
			toast.error('Não deu pra mudar a lista de desejos. Tenta de novo.');
			onFailed();
		});
	}
</script>

<Actions opened={!!card} onBackdropClick={onClose}>
	<ActionsGroup>
		<ActionsLabel class="h-30 w-full">
			{#if card}
				<div class="flex flex-col items-center justify-center gap-2 h-full w-full">
					{#if card.imageUrl}
						<img src={card.imageUrl} alt={card.name} class="ios:rounded-lg material:rounded aspect-[3/4] w-15 object-cover" />
					{/if}
					<span>{card.rarityEmoji} {card.name}</span>
				</div>
			{/if}
		</ActionsLabel>
		<ActionsButton onClick={toggle}>
			{onWishlist ? 'Remover da lista de desejos' : 'Adicionar à lista de desejos'}
		</ActionsButton>
	</ActionsGroup>
	<ActionsGroup>
		<ActionsButton onClick={onClose}>Cancelar</ActionsButton>
	</ActionsGroup>
</Actions>
