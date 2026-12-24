<script lang="ts">
	import { bgImage } from '$lib/css';
	import { List, Checkbox, Stepper } from 'konsta/svelte';
	import { scale, slide } from 'svelte/transition';
	import { emojiOf, isLocked, shapeOf, type ShelfItem } from '$lib/app/shelf.svelte';
	import { t } from '$lib/app/texts';

	let {
		cards,
		selectionMode = false,
		selectedIds,
		quantities,
		readOnly = false,
		onToggleSelect,
		onQuantityChange,
		onOpenActions,
	}: {
		cards: ShelfItem[];
		selectionMode?: boolean;
		selectedIds?: Set<number>;
		quantities?: Record<number, number>;
		readOnly?: boolean;
		onToggleSelect?: (cardId: number) => void;
		onQuantityChange?: (cardId: number, quantity: number) => void;
		onOpenActions?: (card: ShelfItem) => void;
	} = $props();

	const clickable = $derived(selectionMode ? !!onToggleSelect : !!onOpenActions);

	function handleClick(card: ShelfItem) {
		if (selectionMode) onToggleSelect?.(card.id);
		else onOpenActions?.(card);
	}

	const rarity = (name: string) => (t.cards.rarities as Record<string, string>)[name] ?? name;

	function quantityOf(cardId: number) {
		return quantities?.[cardId] ?? 1;
	}
</script>

<List strong outline>
	{#each cards as card (card.id)}
		<li class="hairline-b last:hairline-b-none relative overflow-hidden">
			<button
				type="button"
				onclick={() => handleClick(card)}
				disabled={!clickable}
				class="flex w-full items-center gap-3 px-4 py-3 text-left transition-colors duration-150 active:scale-[0.99] active:duration-0 disabled:pointer-events-none {selectedIds?.has(card.id) ? 'bg-primary/10' : ''}"
			>
				{#if selectionMode}
					<!-- display-only: own onChange here double-fires with the row button's onclick -->
					<div transition:scale={{ duration: 150, start: 0.5 }} class="pointer-events-none">
						<Checkbox checked={selectedIds?.has(card.id) ?? false} />
					</div>
				{/if}
				{#if card.imageUrl}
					<div class="{shapeOf(card)} w-12 shrink-0 rounded-lg bg-cover bg-center {readOnly && isLocked(card) ? 'grayscale opacity-60' : ''}" style={bgImage(card.imageUrl)}></div>
				{:else}
					<div class="{shapeOf(card)} w-12 shrink-0 rounded-lg bg-black/10 dark:bg-white/10"></div>
				{/if}
				<div class="ml-1 min-w-0 flex-1">
					<div class="truncate font-semibold text-black dark:text-white">{card.name}</div>
					<div class="truncate text-sm text-black/55 dark:text-white/55">{card.inAuction ? '📣 ' : ''}{emojiOf(card)} {card.artistName ?? rarity(card.rarityName)}</div>
				</div>
				{#if card.ownedCount > 1}
					<div class="shrink-0 text-sm text-black/55 dark:text-white/55">x{card.ownedCount}</div>
				{/if}
				{#if isLocked(card)}
					<div class="shrink-0 text-sm" title={t.cards.notTradable}>🚫</div>
				{/if}
			</button>
			{#if selectionMode && selectedIds?.has(card.id) && card.ownedCount > 1}
				<div transition:slide={{ duration: 200 }} class="flex items-center justify-between gap-3 border-t border-black/5 px-4 py-2 dark:border-white/10">
					<span class="text-sm text-black/55 dark:text-white/55">{t.cards.quantity}</span>
					<Stepper
						small
						value={quantityOf(card.id)}
						onMinus={() => onQuantityChange?.(card.id, Math.max(1, quantityOf(card.id) - 1))}
						onPlus={() => onQuantityChange?.(card.id, Math.min(card.ownedCount, quantityOf(card.id) + 1))}
					/>
				</div>
			{/if}
		</li>
	{/each}
</List>
