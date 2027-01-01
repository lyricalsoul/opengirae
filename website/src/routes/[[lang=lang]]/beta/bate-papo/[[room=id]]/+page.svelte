<script lang="ts">
	import Meta from '#lib/Meta.svelte';
	import Chat from '#lib/landing/play/chat/Chat.svelte';
	import Frame from '#lib/landing/play/Frame.svelte';

	let { data } = $props();
	const t = $derived(data.site.chat);
</script>

<Meta title={t.title} description={t.description} preview="home" />
<Frame name={data.name} purse={data.purse} ban={data.ban}>
	{#if data.shown}<Chat shown={data.shown} />{/if}
</Frame>
