<script lang="ts">
	import Meta from '$lib/Meta.svelte';
	import Frame from '$lib/landing/play/Frame.svelte';
	import Settings from '$lib/landing/play/Settings.svelte';

	let { data } = $props();
	const t = $derived(data.site.profile.settings);
</script>

<Meta title={t.title} description={t.description} preview="home" />
<Frame name={data.name} purse={data.purse} message={data.message}>
	{#if data.shown}<Settings shown={data.shown} />{/if}
</Frame>
