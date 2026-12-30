<script lang="ts">
	import { Dialog, DialogButton, Preloader, Stepper } from 'konsta/svelte';
	import { CARD_DISCARD_REWARDS } from '@girae/database/constants';
	import { emojiOf, kindOf, wordsFor, type ShelfItem } from '#lib/app/shelf.svelte.ts';
	import { fill, num, pick, t } from '#lib/app/texts.ts';

	let {
		opened,
		cards,
		initialQuantities,
		confirming = false,
		onConfirm,
		onCancel,
	}: {
		opened: boolean;
		cards: ShelfItem[];
		initialQuantities?: Record<number, number>;
		confirming?: boolean;
		onConfirm: (selections: { id: number; quantity: number }[]) => void;
		onCancel: () => void;
	} = $props();

	let quantities = $state<Record<number, number>>({});

	$effect(() => {
		if (opened) quantities = Object.fromEntries(cards.map((c) => [c.id, initialQuantities?.[c.id] ?? 1]));
	});

	function quantityOf(cardId: number) {
		return quantities[cardId] ?? 1;
	}

	function setQuantity(cardId: number, value: number) {
		quantities = { ...quantities, [cardId]: value };
	}

	let estimatedTotal = $derived(
		cards.reduce((sum, c) => sum + (CARD_DISCARD_REWARDS[c.rarityName] ?? 0) * quantityOf(c.id), 0),
	);

	function confirm() {
		onConfirm(cards.map((c) => ({ id: c.id, quantity: quantityOf(c.id) })));
	}
</script>

<Dialog {opened} onBackdropClick={confirming ? undefined : onCancel}>
	{#snippet title()}{fill(pick(wordsFor(kindOf(cards[0] ?? {})).deleteTitle, cards.length), { count: cards.length })}{/snippet}
	<div class="flex max-h-[50vh] flex-col gap-3 overflow-y-auto">
		{#each cards as card (card.id)}
			<div class="flex items-center justify-between gap-3">
				<span class="min-w-0 truncate text-black dark:text-white">{emojiOf(card)} {card.name}</span>
				{#if card.ownedCount > 1}
					<Stepper
						small
						value={quantityOf(card.id)}
						onMinus={() => setQuantity(card.id, Math.max(1, quantityOf(card.id) - 1))}
						onPlus={() => setQuantity(card.id, Math.min(card.ownedCount, quantityOf(card.id) + 1))}
					/>
				{/if}
			</div>
		{/each}
	</div>
	<p class="mt-3 text-black dark:text-white">{fill(t.cards.estimate, { coins: num(estimatedTotal) })}</p>
	{#snippet buttons()}
		<DialogButton disabled={confirming} onClick={onCancel}>{t.common.cancel}</DialogButton>
		<DialogButton strong disabled={confirming} class="bg-red-600! text-white!" onClick={confirm}>
			{#if confirming}<Preloader class="h-4 w-4" />{:else}{t.cards.discard}{/if}
		</DialogButton>
	{/snippet}
</Dialog>
