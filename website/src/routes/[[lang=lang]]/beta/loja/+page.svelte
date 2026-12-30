<script lang="ts">
	import Meta from '#lib/Meta.svelte';
	import Frame from '#lib/landing/play/Frame.svelte';
	import Store from '#lib/landing/play/Store.svelte';

	let { data } = $props();
	const t = $derived(data.site.store);
</script>

<Meta title={t.title} description={t.description} preview="home" />
<Frame name={data.name} purse={data.purse} message={data.message}>
	{#if data.shown}<Store store={data.shown} coins={data.purse.coins} />{/if}
</Frame>
