<script lang="ts">
	import Card from '../Card.svelte';
	import { thumbOf } from './keys';

	// a card's picture, or its name where it has none or it didn't load
	let { id, name, src, square = false, label = false, small = false }: { id: number; name: string; src: string | null; square?: boolean; label?: boolean; small?: boolean } = $props();
	// the original stays the one compared, so an error is about this picture
	const shown = $derived(src && small ? thumbOf(src) : (src ?? ''));
	let broken = $state<string>();
</script>

{#if src && src !== broken}
	<!-- `label`: false where the name is already written beside it -->
	<Card {id} src={shown} lazy={small} name={label ? name : ''} style={square ? 'aspect-ratio: 1' : ''} onerrorcapture={() => (broken = src)} />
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
