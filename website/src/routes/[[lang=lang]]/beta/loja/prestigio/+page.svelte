<script lang="ts">
	import Meta from '#lib/Meta.svelte';
	import Frame from '#lib/landing/play/Frame.svelte';
	import Prestige from '#lib/landing/play/Prestige.svelte';

	let { data } = $props();
	const t = $derived(data.site.prestige);
</script>

<Meta title={t.title} description={t.description} preview="home" />
<Frame name={data.name} purse={data.purse} message={data.message}>
	{#if data.shown}<Prestige shop={data.shown.shop} ascension={data.shown.ascension} />{/if}
</Frame>
