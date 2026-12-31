<script lang="ts">
	import Meta from '#lib/Meta.svelte';
	import Frame from '#lib/landing/play/Frame.svelte';
	import Ranking from '#lib/landing/play/Ranking.svelte';

	let { data } = $props();
	const t = $derived(data.site.ranking);
</script>

<Meta title={t.title} description={t.description} preview="home" />
<Frame name={data.name} purse={data.purse} ban={data.ban}>
	{#if data.shown}<Ranking ranking={data.shown} />{/if}
</Frame>
