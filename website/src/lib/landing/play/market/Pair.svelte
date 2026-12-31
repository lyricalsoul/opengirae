<script lang="ts">
	import Item from './Item.svelte';
	import type { Thing } from './items.svelte';

	// the first of each side, small. what is said beside it has the names
	let { give, get }: { give?: Thing; get?: Thing } = $props();
</script>

<span class="pair" aria-hidden="true">
	{#if give}<Item item={give} />{/if}
	<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M4 8h15M15 4l4 4-4 4M20 16H5M9 12l-4 4 4 4" /></svg>
	{#if get}<Item item={get} />{/if}
</span>

<style>
	.pair {
		display: flex;
		align-items: center;
		gap: 0.4rem;
		flex: none;
	}
	.pair > :global(.item) {
		width: 2.9rem;
	}
	svg {
		width: 1.3rem;
	}
</style>
