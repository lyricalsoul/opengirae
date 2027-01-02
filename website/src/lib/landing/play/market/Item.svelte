<script lang="ts">
	import Picture from '../Picture.svelte';
	import type { Thing } from './items.svelte';

	let { item, count = 1, label = false }: { item: Thing; count?: number; label?: boolean } = $props();
</script>

<span class="item"><Picture id={item.cardId ?? item.entryId!} name={item.name} src={item.imageUrl} square={item.entryId !== null} rarity={item.rarityName} small {label} />{#if count > 1}<em>{count}×</em>{/if}</span>

<style>
	.item {
		position: relative;
		display: block;
	}
	em {
		position: absolute;
		top: -0.5rem;
		right: -0.4rem;
		padding: 0 0.4rem;
		border: 3px solid var(--ink);
		border-radius: 0.5rem;
		background: var(--yellow);
		color: var(--ink);
		font: 900 0.9375rem/1.5 'Girae Text', Arial, sans-serif;
	}
</style>
