<script lang="ts">
	import Meta from '$lib/Meta.svelte';
	import Frame from '$lib/landing/play/Frame.svelte';
	import ProfileEditor from '$lib/landing/play/ProfileEditor.svelte';

	let { data } = $props();
	const t = $derived(data.site.profile);
</script>

<Meta title={t.edit} description={t.description} preview="home" />
<Frame name={data.name} purse={data.purse} message={data.message}>
	{#if data.shown}<ProfileEditor shown={data.shown} name={data.name} />{/if}
</Frame>
