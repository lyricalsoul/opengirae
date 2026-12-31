<script lang="ts">
	import { fill } from '@girae/i18n';
	import Meta from '#lib/Meta.svelte';
	import Frame from '#lib/landing/play/Frame.svelte';
	import Player from '#lib/landing/play/Player.svelte';

	let { data } = $props();
	const t = $derived(data.site.player);
	const name = $derived(data.shown?.name ?? data.name);
</script>

<Meta title={name} description={fill(t.description, { name })} preview="home" />
<Frame name={data.name} purse={data.purse} ban={data.ban}>
	{#if data.shown}<Player player={data.shown} coins={data.purse.coins} />{/if}
</Frame>
