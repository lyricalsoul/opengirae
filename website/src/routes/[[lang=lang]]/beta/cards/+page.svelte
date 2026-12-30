<script lang="ts">
	import Meta from '$lib/Meta.svelte';
	import Frame from '$lib/landing/play/Frame.svelte';
	import Cards from '$lib/landing/play/Cards.svelte';

	let { data } = $props();
	const t = $derived(data.site.cards);
</script>

<Meta title={t.title} description={t.description} preview="home" />
<Frame name={data.name} purse={data.purse} message={data.message}>
	{#if data.shown}<Cards shelf={data.shown} />{/if}
</Frame>
