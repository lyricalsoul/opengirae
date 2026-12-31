<script lang="ts">
	import type { Snippet } from 'svelte';
	import Item from './Item.svelte';
	import { rowKey, type Chosen } from './items.svelte';

	// the two sides of a trade, theirs on top, with what can be done between them
	type Side = { title: string; about: string; items: Chosen[]; more?: Snippet };
	let { theirs, mine, split = false, children }: { theirs: Side; mine: Side; split?: boolean; children: Snippet } = $props();
</script>

{#snippet half(side: Side)}
	<div class="about">
		<h2>{side.title}</h2>
		<p>{side.about}</p>
		{@render side.more?.()}
	</div>
	<div class="hand">{#each side.items as item (rowKey(item))}<Item {item} count={item.count} />{/each}</div>
{/snippet}

<div class={{ table: true, split }}>
	<section>{@render half(theirs)}</section>
	<div class="bar">{@render children()}</div>
	<section>{@render half(mine)}</section>
</div>

<style>
	.table {
		display: grid;
		grid-template: 1fr auto 1fr / minmax(0, 1fr);
		background: var(--cyan);
		color: var(--ink);
	}
	section {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 1.5rem;
		min-height: 19rem;
		padding: 1.3rem 2.5rem;
	}
	.split section:last-child {
		background: var(--yellow);
	}
	.about {
		min-width: 9rem;
	}
	h2 {
		font-size: 1.9rem;
		line-height: 1.1;
		overflow-wrap: anywhere;
	}
	p {
		margin-top: 0.3rem;
		font-weight: 600;
		font-size: 1.1rem;
		line-height: 1.3;
		overflow-wrap: anywhere;
	}
	.hand {
		display: flex;
		align-items: center;
		padding: 0 2rem;
	}
	.hand > :global(.item) {
		width: 12rem;
		rotate: 3deg;
	}
	.hand > :global(.item:nth-child(odd):not(:last-child)) {
		rotate: -4deg;
	}
	.hand > :global(.item + .item) {
		margin-left: -2.5rem;
	}
	.hand > :global(.item:nth-last-child(3)),
	.hand > :global(.item:nth-last-child(3) ~ .item) {
		width: 9.5rem;
	}
	.bar {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.6rem 0.8rem;
		padding: 0.9rem 2.5rem;
		background: var(--ink);
		color: #fff;
		font-weight: 600;
		font-size: 1.05rem;
		line-height: 1.3;
	}
	@media (max-width: 1100px) {
		section {
			padding-inline: 1.5rem;
		}
		.about {
			min-width: 6rem;
		}
		.hand {
			padding: 0;
		}
		.hand > :global(.item) {
			width: 9rem;
		}
		.hand > :global(.item + .item) {
			margin-left: -4.6rem;
		}
	}
	@media (max-width: 820px) {
		section {
			min-height: 14rem;
			padding: 1rem 1.25rem;
			gap: 1rem;
		}
		h2 {
			font-size: 1.45rem;
		}
		p {
			font-size: 1rem;
		}
		.about {
			min-width: 6.5rem;
		}
		.hand > :global(.item) {
			width: min(8.7rem, 36vw);
		}
		.hand > :global(.item + .item) {
			margin-left: -4.6rem;
		}
		.hand > :global(.item:nth-last-child(3)),
		.hand > :global(.item:nth-last-child(3) ~ .item) {
			width: 7rem;
		}
		.bar {
			gap: 0.4rem 0.5rem;
			padding: 0.7rem 1rem;
			font-size: 1rem;
		}
		.bar > :global(.btn) {
			min-height: 2.9rem;
			padding: 0 0.5rem;
			border-width: 3px;
			font-size: 0.9375rem;
		}
	}
</style>
