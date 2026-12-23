<script lang="ts">
	import type { Snippet } from 'svelte';
	import Header from './Header.svelte';
	import Lettering from './Lettering.svelte';

	let {
		heading,
		links,
		intro,
		aside,
		children
	}: { heading: string; links: { href: string; label: string }[]; intro: Snippet; aside: Snippet; children: Snippet } = $props();
</script>

<div class="page">
	<Header {links} />
	<main>
		<h1 class="ink"><Lettering text={heading} /></h1>
		<p class="intro">{@render intro()}</p>
		<div class="columns">
			<aside>{@render aside()}</aside>
			<div>{@render children()}</div>
		</div>
	</main>
</div>

<style>
	main {
		max-width: 76rem;
		margin: 0 auto;
		padding: 8.5rem clamp(1.25rem, 4vw, 4rem) 6rem;
		overflow: visible;
	}
	h1 {
		width: min(100%, 34rem);
	}
	.intro {
		max-width: 36rem;
		margin: 1.25rem 0 3.5rem;
	}
	.columns {
		display: grid;
		grid-template-columns: 15rem minmax(0, 1fr);
		gap: 3rem 4rem;
		align-items: start;
	}
	aside {
		position: sticky;
		top: 2rem;
	}
	aside :global(nav) {
		display: grid;
	}
	aside :global(nav a) {
		padding: 0.3rem 0;
		text-decoration: none;
	}
	aside :global(nav a:hover) {
		text-decoration: underline;
	}
	.columns :global(section) {
		margin-bottom: 4rem;
		scroll-margin-top: 1.5rem;
	}
	.columns :global(h2) {
		width: fit-content;
		margin-bottom: 1rem;
		padding: 0.15em 0.4em 0.2em;
		background: var(--magenta);
		color: var(--ink);
		font-weight: 900;
		font-size: 2rem;
		line-height: 1.1;
		letter-spacing: -0.02em;
	}
	@media (max-width: 820px) {
		main {
			padding-top: 6.5rem;
		}
		.intro {
			margin-bottom: 2rem;
		}
		.columns {
			grid-template-columns: minmax(0, 1fr);
		}
		aside {
			position: static;
		}
		aside :global(nav) {
			display: flex;
			flex-wrap: wrap;
			gap: 0.25rem 1.25rem;
		}
	}
</style>
