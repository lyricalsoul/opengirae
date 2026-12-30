<script lang="ts">
	import Meta from '#lib/Meta.svelte';
	import Frame from '#lib/landing/play/Frame.svelte';
	import Girar from '#lib/landing/play/Girar.svelte';

	let { data } = $props();
	const t = $derived(data.site.draw);
	// svelte-ignore state_referenced_locally
	let purse = $state(data.game?.purse);
</script>

<Meta title={t.title} description={t.description} preview="home" />
<Frame name={data.name} {purse} message={data.message}>
	{#if data.game && purse}<Girar game={data.game} bind:purse />{/if}
</Frame>
