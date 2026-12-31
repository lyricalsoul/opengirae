<script lang="ts" generics="T extends { id: number }">
	import type { Snippet } from 'svelte';

	// the rows of the list on the left
	let { rows, open, href, line }: { rows: T[]; open?: number; href: (row: T) => string; line: Snippet<[T]> } = $props();
</script>

<ul>
	{#each rows as row (row.id)}
		<li><a href={href(row)} aria-current={row.id === open ? 'true' : undefined}>{@render line(row)}</a></li>
	{/each}
</ul>

<style>
	ul {
		margin: 0 0 0 -0.8rem;
		padding: 0;
		list-style: none;
	}
	a {
		display: flex;
		align-items: center;
		gap: 0.9rem;
		padding: 0.65rem 0.8rem;
		border-radius: 0.7rem;
		text-decoration: none;
	}
	a > :global(span:last-child) {
		min-width: 0;
		overflow-wrap: anywhere;
		line-height: 1.25;
		font-size: 1rem;
		font-weight: 600;
	}
	a :global(b) {
		display: block;
		font-weight: 800;
		font-size: 1.15rem;
		line-height: 1.2;
	}
	a:hover :global(b) {
		text-decoration: underline;
	}
	@media (min-width: 821px) {
		a[aria-current] {
			background: var(--fg);
			color: var(--bg);
		}
	}
</style>
