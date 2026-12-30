<script lang="ts">
	import Meta from '$lib/Meta.svelte';
	import Frame from '$lib/landing/play/Frame.svelte';
	import Folder from '$lib/landing/play/Folder.svelte';

	let { data } = $props();
	const t = $derived(data.site.cards);
</script>

<Meta title={data.shown?.name ?? t.title} description={t.description} preview="home" />
<Frame name={data.name} purse={data.purse} message={data.message}>
	{#if data.shown}<Folder folder={data.shown} />{/if}
</Frame>
