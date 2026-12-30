<script lang="ts">
	import Meta from '$lib/Meta.svelte';
	import Ascend from '$lib/landing/play/Ascend.svelte';
	import Frame from '$lib/landing/play/Frame.svelte';

	let { data } = $props();
	const t = $derived(data.site.prestige);
</script>

<Meta title={t.ascend} description={t.description} preview="home" />
<Frame name={data.name} purse={data.purse} message={data.message}>
	{#if data.shown}<Ascend shown={data.shown} prestige={data.prestige} />{/if}
</Frame>
