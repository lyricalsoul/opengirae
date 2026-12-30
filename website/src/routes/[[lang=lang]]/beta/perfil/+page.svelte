<script lang="ts">
	import Meta from '#lib/Meta.svelte';
	import Frame from '#lib/landing/play/Frame.svelte';
	import Profile from '#lib/landing/play/Profile.svelte';

	let { data } = $props();
	const t = $derived(data.site.profile);
</script>

<Meta title={t.title} description={t.description} preview="home" />
<Frame name={data.name} purse={data.purse} message={data.message}>
	{#if data.shown}<Profile shown={data.shown} name={data.name} handle={data.handle} />{/if}
</Frame>
