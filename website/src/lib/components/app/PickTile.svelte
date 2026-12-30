<script lang="ts">
	import { assetUrl } from '#lib/app/assets.ts';
	import { CheckmarkCircleFill } from 'framework7-icons/svelte';
	import { shapeOf, type WishItem } from '#lib/app/shelf.svelte.ts';

	let { item, picked, note = '', disabled = false, onPick }: { item: Pick<WishItem, 'name' | 'imageUrl' | 'rarityEmoji'> & { type?: string | null }; picked: boolean; note?: string; disabled?: boolean; onPick: () => void } = $props();
</script>

<button type="button" aria-pressed={picked} {disabled} onclick={onPick} class="min-w-0 text-left disabled:opacity-40">
	<span class="relative block {shapeOf(item)} overflow-hidden rounded-xl bg-black/5 dark:bg-white/5 {picked ? 'ring-primary ring-3' : ''}">
		{#if item.imageUrl}<img src={assetUrl(item.imageUrl)} alt="" loading="lazy" class="h-full w-full object-cover" />{/if}
		{#if picked}<CheckmarkCircleFill class="text-primary absolute top-1 right-1 h-6 w-6 rounded-full bg-white" />{/if}
	</span>
	<span class="mt-1 block truncate text-xs text-black dark:text-white">{item.rarityEmoji} {item.name}</span>
	{#if note}<span class="block truncate text-xs text-black/55 dark:text-white/55">{note}</span>{/if}
</button>
