<script lang="ts">
	import { bgImage } from '#lib/css.ts';
	import { Card } from 'konsta/svelte';
	import { coins, t } from '#lib/app/texts.ts';

	type Item = { id: number; title: string; description: string; price: number; itemURL: string; type: string };

	let {
		item,
		owned,
		equipped,
		open = false,
		onOpen,
	}: { item: Item; owned: boolean; equipped: boolean; open?: boolean; onOpen: (item: Item) => void } = $props();

	let status = $derived(equipped ? t.store.equipped : owned ? t.store.owned : coins(item.price));
</script>

<Card outline class="m-0! lg:cursor-pointer {open ? 'lg:ring-primary lg:ring-3' : ''}" onclick={() => onOpen(item)}>
	{#snippet header()}
		<div
			class="ios:-mx-4 ios:-mt-4 ios:-mb-4 material:rounded-xl {item.type === 'profile' ? 'aspect-3/2' : item.type === 'background' ? 'aspect-3/1 lg:aspect-3/2' : 'aspect-3/1'} bg-cover bg-center"
			style={bgImage(item.itemURL)}
		></div>
	{/snippet}
	<div class="min-w-0">
		<div class="truncate font-bold text-black dark:text-white">{item.title}</div>
		<div class="truncate text-sm text-black/55 dark:text-white/55">{item.description}</div>
	</div>
	<div class="mt-2 text-sm font-bold text-black/55 dark:text-white/55">{status}</div>
</Card>
