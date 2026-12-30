<script lang="ts">
	import { List, ListItem, Stepper } from 'konsta/svelte';
	import { MAX_COPIES_PER_ITEM } from '@girae/database/tradeRules';
	import { rowKey, type Chosen } from '#lib/app/market.svelte.ts';

	let { chosen, onCount }: { chosen: Chosen[]; onCount: (item: Chosen, count: number) => void } = $props();

	const several = $derived(chosen.filter((c) => c.owned > 1));
</script>

{#if several.length > 0}
	<List strong inset class="my-3!">
		{#each several as item (rowKey(item))}
			<ListItem title={`${item.rarityEmoji} ${item.name}`}>
				{#snippet after()}
					<Stepper
						small
						value={item.count}
						onMinus={() => onCount(item, Math.max(1, item.count - 1))}
						onPlus={() => onCount(item, Math.min(item.owned, MAX_COPIES_PER_ITEM, item.count + 1))}
					/>
				{/snippet}
			</ListItem>
		{/each}
	</List>
{/if}
