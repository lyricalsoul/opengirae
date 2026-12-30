<script lang="ts">
	import type { Section } from '#lib/guide.ts';
	import Rich from './Rich.svelte';

	let { messages, meaning }: NonNullable<Section['chat']> = $props();
</script>

<figure>
	<div lang="pt-BR">
		{#each messages as { from, text, buttons }, i (i)}
			<div class="message {from}">
				<p><Rich {text} /></p>
				{#if buttons.length}
					<ul class={{ row: buttons.length > 4 }}>
						{#each buttons as label (label)}<li>{label}</li>{/each}
					</ul>
				{/if}
			</div>
		{/each}
	</div>
	<figcaption>{meaning}</figcaption>
</figure>

<style>
	figure {
		max-width: 38rem;
		margin: 1.75rem 0;
	}
	.message {
		width: fit-content;
		max-width: min(100%, 30rem);
		margin-bottom: 0.6rem;
		font-size: 1rem;
		line-height: 1.4;
	}
	.message p {
		padding: 0.7rem 1rem 0.8rem;
		border-radius: 0.9rem;
		background: color-mix(in srgb, var(--fg) 9%, var(--bg));
		white-space: pre-line;
		overflow-wrap: anywhere;
	}
	.player {
		margin-left: auto;
	}
	.player p {
		background: var(--cyan);
		color: var(--ink);
	}
	ul {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: 0.3rem;
		margin-top: 0.3rem;
		padding: 0;
		list-style: none;
	}
	.row {
		grid-template-columns: repeat(6, 1fr);
	}
	li {
		padding: 0.45rem 0.6rem;
		border-radius: 0.5rem;
		background: color-mix(in srgb, var(--fg) 16%, var(--bg));
		font-weight: 700;
		font-size: 0.9375rem;
		text-align: center;
	}
	figcaption {
		max-width: 36rem;
		font-size: 1rem;
		color: color-mix(in srgb, var(--fg) 72%, var(--bg));
	}
</style>
