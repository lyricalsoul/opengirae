<script lang="ts">
	import Meta from '$lib/Meta.svelte';
	import Frame from '$lib/landing/play/Frame.svelte';
	import Girar from '$lib/landing/play/Girar.svelte';

	let { data } = $props();
	const t = $derived(data.site.draw);
	// svelte-ignore state_referenced_locally
	let purse = $state(data.game?.purse);
</script>

<Meta title={t.title} description={t.description} preview="home" />
<Frame name={data.name} {purse}>
	{#if data.game && purse}
		<Girar game={data.game} bind:purse />
	{:else}
		<p class="banned">{data.message || t.banned}</p>
	{/if}
</Frame>

<style>
	.banned {
		padding: 3rem clamp(1.25rem, 4vw, 4rem);
		font-size: 1.5rem;
		font-weight: 700;
	}
</style>
