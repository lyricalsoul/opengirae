<script lang="ts">
	import { Toolbar, ToolbarPane, Button } from 'konsta/svelte';
	import { telegramTrpc } from '#lib/trpc/telegramClient.ts';
	import { toast } from '#lib/stores/toast.svelte.ts';
	import { CARD_DISCARD_REWARDS } from '@girae/database/constants';
	import DiscardConfirmDialog from './DiscardConfirmDialog.svelte';
	import { kindOf, wordsFor, type ShelfItem } from '#lib/app/shelf.svelte.ts';
	import { fill, num, pick, t } from '#lib/app/texts.ts';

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

<Toolbar class="left-0 bottom-safe-19 fixed z-20 lg:absolute lg:bottom-0" innerClass="w-full!">
	<ToolbarPane class="w-full items-center justify-between gap-3 pr-1.5 pl-4">
	<div class="min-w-0 truncate text-sm">{fill(pick(t.cards.selected, selectedCards.length), { count: selectedCards.length, coins: num(estimatedTotal) })}</div>
	<div class="shrink-0"><Button rounded class="bg-red-600! text-white!" onClick={() => (confirmOpen = true)}>{t.cards.discard}</Button></div>
	</ToolbarPane>
</Toolbar>

<DiscardConfirmDialog
	opened={confirmOpen}
	cards={selectedCards}
	initialQuantities={quantities}
	confirming={discarding}
	onConfirm={confirmDiscard}
	onCancel={() => (confirmOpen = false)}
/>
