<script lang="ts">
	import type { Snippet } from 'svelte';
	import { page } from '$app/state';

	// the list to pick from beside what is being put together. on a phone the list opens over it
	let { picker, children }: { picker: Snippet; children: Snippet } = $props();
</script>

<div class={{ bench: true, picking: page.state.picking }}>
	<div class="from">{@render picker()}</div>
	<div class="into">{@render children()}</div>
</div>

<style>
	.bench {
		display: grid;
		grid-template-columns: 29rem minmax(0, 1fr);
		min-height: 44rem;
		padding-left: var(--gut);
	}
	.from {
		padding: 1.3rem 1.6rem 2rem 0;
	}
	.into {
		display: grid;
	}
	@media (max-width: 1100px) {
		.bench {
			grid-template-columns: 20rem minmax(0, 1fr);
		}
	}
	@media (max-width: 820px) {
		.bench {
			display: block;
			min-height: 0;
			padding: 0;
		}
		.from {
			padding: 1rem var(--gut);
		}
		.into {
			min-height: calc(var(--room) - 3.25rem);
		}
		.bench:not(.picking) .from,
		.picking .into {
			display: none;
		}
	}
</style>
