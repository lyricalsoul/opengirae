<script lang="ts">
	import Meta from '#lib/Meta.svelte';
	import Frame from '#lib/landing/play/Frame.svelte';
	import Collection from '#lib/landing/play/Collection.svelte';

	let { data } = $props();
	const t = $derived(data.site.cards);
</script>

<Meta title={data.shown?.name ?? t.title} description={t.description} preview="home" />
<Frame name={data.name} purse={data.purse} message={data.message}>
	{#if data.shown}<Collection collection={data.shown} />{/if}
</Frame>
