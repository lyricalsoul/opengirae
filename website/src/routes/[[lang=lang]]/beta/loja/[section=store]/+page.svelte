<script lang="ts">
	import Meta from '$lib/Meta.svelte';
	import Frame from '$lib/landing/play/Frame.svelte';
	import StoreItems from '$lib/landing/play/StoreItems.svelte';

	let { data } = $props();
	const t = $derived(data.site.store);
</script>

<Meta title={data.shown ? t.sections[data.shown.section].title : t.title} description={t.description} preview="home" />
<Frame name={data.name} purse={data.purse} message={data.message}>
	{#if data.shown}<StoreItems shown={data.shown} coins={data.purse.coins} />{/if}
</Frame>
