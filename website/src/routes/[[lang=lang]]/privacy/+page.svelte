<script lang="ts">
	import Meta from '#lib/Meta.svelte';

	let { data } = $props();
</script>

<Meta title={data.site.header.privacyTitle} description={data.site.header.privacyDescription} preview="home" />

<main>
	<data.Policy />
</main>

<style>
	:global(html) {
		color-scheme: light dark;
		background: light-dark(#fff, #120e16);
		color: light-dark(#120e16, #f4ece8);
	}
	main {
		max-width: 42rem;
		margin: 0 auto;
		padding: 4rem 1.25rem 6rem;
		font: 1.0625rem/1.6 'Schibsted Grotesk', Helvetica, Arial, sans-serif;
	}
	main :global(h1) {
		margin: 0;
		font-size: 2.5rem;
		line-height: 1.1;
	}
	main :global(h2) {
		margin: 2.5rem 0 0.5rem;
		font-size: 1.375rem;
	}
	main :global(h3) {
		margin: 1.5rem 0 0.5rem;
		font-size: 1.0625rem;
	}
	main :global(code) {
		overflow-wrap: anywhere;
	}
	main :global(li) {
		margin-bottom: 0.5rem;
	}
	main :global(a) {
		color: inherit;
	}
</style>
