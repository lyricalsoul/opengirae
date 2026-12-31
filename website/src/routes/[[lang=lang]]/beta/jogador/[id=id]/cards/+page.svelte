<script lang="ts">
	import { fill } from '@girae/i18n';
	import Meta from '#lib/Meta.svelte';
	import Frame from '#lib/landing/play/Frame.svelte';
	import GiftCards from '#lib/landing/play/GiftCards.svelte';

	let { data } = $props();
	const t = $derived(data.site.player);
	const name = $derived(data.shown?.name ?? data.name);
</script>

<Meta title={fill(t.cards.title, { name })} description={fill(t.description, { name })} preview="home" />
<Frame name={data.name} purse={data.purse} ban={data.ban}>
	{#if data.shown}<GiftCards gift={data.shown} />{/if}
</Frame>
