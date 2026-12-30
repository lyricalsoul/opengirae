<script lang="ts">
	import Card from '../Card.svelte';

	// a card's picture, or its name where it has none or it didn't load
	let { id, name, src, square = false, label = false }: { id: number; name: string; src: string | null; square?: boolean; label?: boolean } = $props();
	let broken = $state<string>();
</script>

{#if src && src !== broken}
	<!-- `label`: false where the name is already written beside it -->
	<Card {id} {src} name={label ? name : ''} style={square ? 'aspect-ratio: 1' : ''} onerrorcapture={() => (broken = src)} />
{:else}
	<div class={{ none: true, square }}>{name}</div>
{/if}

<style>
	.none {
		aspect-ratio: 450 / 630;
		display: grid;
		place-items: center;
		overflow: hidden;
		padding: 0.6rem;
		border: 4px solid var(--ink);
		border-radius: 0.8rem;
		background: #fff;
		color: var(--ink);
		font-weight: 800;
		line-height: 1.1;
		text-align: center;
		overflow-wrap: anywhere;
	}
	.square {
		aspect-ratio: 1;
	}
</style>
