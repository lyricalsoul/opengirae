<script lang="ts">
	import { Toolbar, Button } from 'konsta/svelte';
	import { telegramTrpc } from '$lib/trpc/telegramClient';
	import { toast } from '$lib/stores/toast.svelte';
	import { CARD_DISCARD_REWARDS } from '@girae/database/constants';
	import DiscardConfirmDialog from './DiscardConfirmDialog.svelte';
	import { kindOf, wordsFor, type ShelfItem } from '$lib/app/shelf.svelte';
	import { fill, pick, t } from '$lib/app/texts';

	let {
		selectedCards,
		quantities,
		onDone,
	}: {
		selectedCards: ShelfItem[];
		quantities: Record<number, number>;
		onDone: () => void;
	} = $props();

	let confirmOpen = $state(false);
	let discarding = $state(false);

	let estimatedTotal = $derived(
		selectedCards.reduce((sum, c) => sum + (CARD_DISCARD_REWARDS[c.rarityName] ?? 0) * (quantities[c.id] ?? 1), 0),
	);

	async function confirmDiscard(selections: { id: number; quantity: number }[]) {
		discarding = true;
		const kind = kindOf(selectedCards[0]!);
		const ids = selections.flatMap((s) => Array(s.quantity).fill(s.id));
		try {
			const result = await telegramTrpc.telegram[kind].discardMany.mutate({ ids });
			if (!result.ok) toast.error(wordsFor(kind).noLongerOwned);
		} catch {
			toast.error(wordsFor(kind).discardFailed);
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
