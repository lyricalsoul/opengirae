<script lang="ts">
	import Meta from '#lib/Meta.svelte';
	import Frame from '#lib/landing/play/Frame.svelte';
	import Market from '#lib/landing/play/market/Market.svelte';

	let { data } = $props();
	const t = $derived(data.site.market);
</script>

<Meta title={t.title} description={t.description} preview="home" />
<Frame name={data.name} purse={data.purse} message={data.message}>
	{#if data.market}<Market market={data.market} coins={data.purse.coins} />{/if}
</Frame>
