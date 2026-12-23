<script lang="ts">
	import { Toolbar, Button } from 'konsta/svelte';
	import { telegramTrpc } from '$lib/trpc/telegramClient';
	import { toast } from '$lib/stores/toast.svelte';
	import { CARD_DISCARD_REWARDS } from '@girae/database/constants';
	import DiscardConfirmDialog from './DiscardConfirmDialog.svelte';
	import { fill, pick, t } from '$lib/app/texts';

	type Card = { id: number; name: string; rarityEmoji: string; rarityName: string; ownedCount: number };

	let {
		selectedCards,
		quantities,
		onDone,
	}: {
		selectedCards: Card[];
		quantities: Record<number, number>;
		onDone: () => void;
	} = $props();

	let confirmOpen = $state(false);
	let discarding = $state(false);

	let estimatedTotal = $derived(
		selectedCards.reduce((sum, c) => sum + (CARD_DISCARD_REWARDS[c.rarityName] ?? 0) * (quantities[c.id] ?? 1), 0),
	);

	async function confirmDiscard(selections: { cardId: number; quantity: number }[]) {
		discarding = true;
		const cardIds = selections.flatMap((s) => Array(s.quantity).fill(s.cardId));
		try {
			const result = await telegramTrpc.telegram.cards.discardMany.mutate({ cardIds });
			if (!result.ok) toast.error(t.cards.noLongerOwned);
		} catch {
			toast.error(t.cards.discardFailed);
		} finally {
			discarding = false;
			confirmOpen = false;
			onDone();
		}
	}
</script>

<Toolbar class="left-0 bottom-safe-16 fixed z-20" innerClass="items-center">
	<div class="left">{fill(pick(t.cards.selected, selectedCards.length), { count: selectedCards.length, coins: estimatedTotal })}</div>
	<div class="right"><Button rounded onClick={() => (confirmOpen = true)}>{t.cards.discard}</Button></div>
</Toolbar>

<DiscardConfirmDialog
	opened={confirmOpen}
	cards={selectedCards}
	initialQuantities={quantities}
	confirming={discarding}
	onConfirm={confirmDiscard}
	onCancel={() => (confirmOpen = false)}
/>
