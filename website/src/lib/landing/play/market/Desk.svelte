<script lang="ts">
	import type { Snippet } from 'svelte';
	import Back from './Back.svelte';

	// what there is on the left, and the open one on the right. a phone shows one or the other
	let { open, back, list, panel }: { open: boolean; back: { href: string; text: string }; list: Snippet; panel: Snippet } = $props();
</script>

<div class={{ desk: true, open }}>
	{#if open}<Back {...back} />{/if}
	<div class="side-list">{@render list()}</div>
	<div class="panel">{@render panel()}</div>
</div>

<style>
	.desk {
		display: grid;
		grid-template-columns: 25rem minmax(0, 1fr);
		min-height: 44rem;
		padding-left: var(--gut);
	}
	.side-list {
		padding: 1.2rem 1.4rem 2rem 0;
	}
	.panel {
		display: grid;
	}
	@media (max-width: 1100px) {
		.desk {
			grid-template-columns: 20rem minmax(0, 1fr);
		}
	}
	@media (max-width: 820px) {
		.desk {
			display: block;
			min-height: 0;
			padding: 0;
		}
		.side-list {
			padding: 1rem var(--gut) 2rem;
		}
		.desk:not(.open) .panel,
		.open .side-list {
			display: none;
		}
		.panel {
			min-height: calc(var(--room) - 3.25rem);
		}
	}
</style>
