<script lang="ts">
	import { bgImage } from '#lib/css.ts';
	import { List, Checkbox, Stepper } from 'konsta/svelte';
	import { HammerFill, LockFill } from 'framework7-icons/svelte';
	import { scale, slide } from 'svelte/transition';
	import { emojiOf, isLocked, rarityOf, shapeOf, type ShelfItem } from '#lib/app/shelf.svelte.ts';
	import { t } from '#lib/app/texts.ts';
	import { wide } from '#lib/app/wide.svelte.ts';

	let {
		cards,
		selectionMode = false,
		selectedIds,
		quantities,
		readOnly = false,
		openId,
		onToggleSelect,
		onQuantityChange,
		onOpenActions,
	}: {
		cards: ShelfItem[];
		selectionMode?: boolean;
		selectedIds?: Set<number>;
		quantities?: Record<number, number>;
		readOnly?: boolean;
		// the one in the side panel, on a computer
		openId?: number;
		onToggleSelect?: (cardId: number) => void;
		onQuantityChange?: (cardId: number, quantity: number) => void;
		onOpenActions?: (card: ShelfItem) => void;
	} = $props();

	const clickable = $derived(selectionMode ? !!onToggleSelect : !!onOpenActions);

	function handleClick(card: ShelfItem) {
		if (selectionMode) onToggleSelect?.(card.id);
		else onOpenActions?.(card);
	}

	function quantityOf(cardId: number) {
		return quantities?.[cardId] ?? 1;
	}

	// opening the panel makes the grid narrower, which moves the card that was clicked
	const keepInView = (node: HTMLElement, open: boolean) => ({
		update(now: boolean) {
			if (now && !open) requestAnimationFrame(() => node.scrollIntoView({ block: 'nearest' }));
			open = now;
		},
	});
</script>

{#snippet copies(card: ShelfItem)}
	<Stepper
		small
		value={quantityOf(card.id)}
		onMinus={() => onQuantityChange?.(card.id, Math.max(1, quantityOf(card.id) - 1))}
		onPlus={() => onQuantityChange?.(card.id, Math.min(card.ownedCount, quantityOf(card.id) + 1))}
	/>
{/snippet}

{#snippet marks(card: ShelfItem, locked: boolean)}
	{#if card.inAuction}<span title={t.auctions.title}><HammerFill class="mr-1 inline h-3.5 w-3.5 align-[-2px]" /></span>{/if}{#if locked}<span title={t.cards.notTradable}><LockFill class="mr-1 inline h-3.5 w-3.5 align-[-2px]" /></span>{/if}
{/snippet}

{#if wide.current}
<div class="grid grid-cols-[repeat(auto-fill,minmax(9.5rem,1fr))] items-start gap-4 p-4">
	{#each cards as card (card.id)}
		{@const marked = selectionMode ? selectedIds?.has(card.id) : openId === card.id}
		<div class="min-w-0 scroll-mt-20" use:keepInView={openId === card.id}>
			<button type="button" onclick={() => handleClick(card)} disabled={!clickable} aria-pressed={selectionMode ? !!marked : undefined} class="block w-full cursor-pointer text-left disabled:cursor-auto">
				<span
					class="relative block {shapeOf(card)} rounded-xl bg-black/10 bg-cover bg-center dark:bg-white/10 {marked ? 'ring-primary ring-3' : 'hover:opacity-85'} {readOnly && isLocked(card) ? 'grayscale opacity-60' : ''}"
					style={card.imageUrl ? bgImage(card.imageUrl) : ''}
				>
					{#if selectionMode}<span class="pointer-events-none absolute top-2 left-2 rounded-full bg-black/40"><Checkbox checked={!!marked} /></span>{/if}
					{#if card.ownedCount > 1}<span class="absolute top-2 right-2 rounded-full bg-black/70 px-2 py-0.5 text-xs font-semibold text-white">x{card.ownedCount}</span>{/if}
				</span>
				<span class="mt-2 block truncate text-sm font-semibold text-black dark:text-white">{card.name}</span>
				<span class="block truncate text-xs text-black/55 dark:text-white/55">{@render marks(card, isLocked(card))}{emojiOf(card)} {card.artistName ?? rarityOf(card)}</span>
			</button>
			{#if selectionMode && marked && card.ownedCount > 1}<div class="mt-2">{@render copies(card)}</div>{/if}
		</div>
	{/each}
</div>
{:else}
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
					<div class="truncate text-sm text-black/55 dark:text-white/55">{@render marks(card, false)}{emojiOf(card)} {card.artistName ?? rarityOf(card)}</div>
				</div>
				{#if card.ownedCount > 1}
					<div class="shrink-0 text-sm text-black/55 dark:text-white/55">x{card.ownedCount}</div>
				{/if}
				{#if isLocked(card)}
					<div class="shrink-0 text-black/55 dark:text-white/55" title={t.cards.notTradable}><LockFill class="h-4 w-4" /></div>
				{/if}
			</button>
			{#if selectionMode && selectedIds?.has(card.id) && card.ownedCount > 1}
				<div transition:slide={{ duration: 200 }} class="flex items-center justify-between gap-3 border-t border-black/5 px-4 py-2 dark:border-white/10">
					<span class="text-sm text-black/55 dark:text-white/55">{t.cards.quantity}</span>
					{@render copies(card)}
				</div>
			{/if}
		</li>
	{/each}
</List>
{/if}
