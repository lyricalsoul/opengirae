<script lang="ts">
	import Meta from '#lib/Meta.svelte';
	import Blocked from '#lib/landing/play/Blocked.svelte';
	import Frame from '#lib/landing/play/Frame.svelte';

	let { data } = $props();
	const t = $derived(data.site.profile.settings);
</script>

<Meta title={t.blocked} description={t.description} preview="home" />
<Frame name={data.name} purse={data.purse} ban={data.ban}>
	{#if data.shown}<Blocked shown={data.shown} />{/if}
</Frame>
