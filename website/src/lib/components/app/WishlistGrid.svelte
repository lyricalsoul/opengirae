<script lang="ts">
	import { assetUrl } from '#lib/app/assets.ts';
	import { dndzone } from 'svelte-dnd-action';
	import type { DndEvent } from 'svelte-dnd-action';
	import { shapeOf, type WishItem } from '#lib/app/shelf.svelte.ts';

	let {
		items = $bindable(),
		reorderable,
		onOpen,
		onReorder,
	}: {
		items: WishItem[];
		reorderable: boolean;
		onOpen: (card: WishItem) => void;
		onReorder: (ids: number[]) => void;
	} = $props();

	function handleConsider(e: CustomEvent<DndEvent<WishItem>>) {
		items = e.detail.items;
	}

	function handleFinalize(e: CustomEvent<DndEvent<WishItem>>) {
		items = e.detail.items;
		onReorder(items.map((c) => c.id));
	}
</script>

<div
	class="grid grid-cols-3 gap-2 p-4 sm:grid-cols-4 lg:grid-cols-[repeat(auto-fill,minmax(9.5rem,1fr))] lg:gap-4"
	use:dndzone={{ items, flipDurationMs: 150, dragDisabled: !reorderable }}
	onconsider={handleConsider}
	onfinalize={handleFinalize}
>
	{#each items as card (card.id)}
		<button
			type="button"
			onclick={() => onOpen(card)}
			class="ios:rounded-2xl material:rounded-xl relative {shapeOf(card)} overflow-hidden border-2 border-transparent bg-black/5 dark:bg-white/5"
		>
			{#if card.imageUrl}
				<img src={assetUrl(card.imageUrl)} alt={card.name} loading="lazy" class="absolute inset-0 h-full w-full object-cover" />
			{/if}
		</button>
	{/each}
</div>
