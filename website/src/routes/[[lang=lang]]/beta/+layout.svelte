<script lang="ts">
	let { children } = $props();
</script>

<!-- not announced anywhere yet, so search engines stay out too -->
<svelte:head><meta name="robots" content="noindex" /></svelte:head>
{@render children()}
