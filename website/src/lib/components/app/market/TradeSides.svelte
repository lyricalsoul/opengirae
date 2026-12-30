<script lang="ts">
	import { assetUrl } from '#lib/app/assets.ts';
	import { Card, Icon } from 'konsta/svelte';
	import { ArrowRightArrowLeft } from 'framework7-icons/svelte';
	import { shapeOf } from '#lib/app/shelf.svelte.ts';
	import { rowKey, type Counted } from '#lib/app/market.svelte.ts';
	import { t } from '#lib/app/texts.ts';

	type Side = { items: Counted[]; label: string };

	// what the person looking gives is always on the left
	let {
		give,
		receive,
		active,
		onSide,
		large = false,
	}: {
		give: Side;
		receive: Side;
		active?: 'give' | 'receive';
		onSide?: (side: 'give' | 'receive') => void;
		// on a computer the open trade has room for bigger pictures
		large?: boolean;
	} = $props();

	const width = (item: Counted) => (large ? (item.type ? 'w-16 xl:w-40' : 'w-15 xl:w-36') : item.type ? 'w-16' : 'w-15');
	const overlap = $derived(large ? '-ml-7 xl:-ml-24' : '-ml-7');
</script>

{#snippet content(title: string, { items, label }: Side)}
	<span class="block text-sm text-black/55 dark:text-white/55">{title}</span>
	<span class="my-2 flex h-20 {large ? 'xl:h-48' : ''} items-center">
		{#each items as item, i (rowKey(item))}
			{#if item.imageUrl}
				<img src={assetUrl(item.imageUrl)} alt="" loading="lazy" class="{shapeOf(item)} {width(item)} {i ? overlap : ''} shrink-0 rounded-lg object-cover shadow" />
			{:else}
				<span class="{shapeOf(item)} {width(item)} {i ? overlap : ''} shrink-0 rounded-lg bg-black/10 dark:bg-white/10"></span>
			{/if}
		{:else}
			<span class="aspect-[3/4] w-15 {large ? 'xl:w-36' : ''} rounded-lg border-2 border-dashed border-black/20 dark:border-white/20"></span>
		{/each}
	</span>
	<span class="line-clamp-2 text-sm text-black dark:text-white">{label}</span>
{/snippet}

{#snippet side(name: 'give' | 'receive', title: string, value: Side)}
	{#if onSide}
		<button type="button" aria-pressed={active === name} onclick={() => onSide(name)} class="flex min-w-0 flex-1 flex-col rounded-xl p-2 text-left {active === name ? 'bg-black/5 dark:bg-white/10' : ''}">
			{@render content(title, value)}
		</button>
	{:else}
		<div class="min-w-0 flex-1 p-2 text-left">{@render content(title, value)}</div>
	{/if}
{/snippet}

<Card class="m-0!" contentWrapPadding="p-2">
	<div class="flex items-stretch gap-1">
		{@render side('give', t.market.youGive, give)}
		<Icon class="shrink-0 self-center text-black/40 dark:text-white/40"><ArrowRightArrowLeft class="h-5 w-5" /></Icon>
		{@render side('receive', t.market.youGet, receive)}
	</div>
</Card>
