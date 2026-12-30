<script lang="ts">
	import Meta from '#lib/Meta.svelte';
	import Frame from '#lib/landing/play/Frame.svelte';
	import Notices from '#lib/landing/play/Notices.svelte';

	let { data } = $props();
	const t = $derived(data.site.notices);
</script>

<Meta title={t.title} description={t.description} preview="home" />
<Frame name={data.name} purse={data.purse} message={data.message}>
	{#if data.shown}<Notices notices={data.shown} />{/if}
</Frame>
