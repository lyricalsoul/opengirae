<script lang="ts">
	import { untrack } from 'svelte';
	import { Page, Navbar, Link, Searchbar, Popup } from 'konsta/svelte';
	import { MAX_ITEMS_PER_TRADE_SIDE } from '@girae/database/constants';
	import { MAX_COPIES_PER_ITEM } from '@girae/database/tradeRules';
	import { toast } from '#lib/stores/toast.svelte.ts';
	import { debounced } from '#lib/debounced.svelte.ts';
	import { isSame, type Chosen, type Pickable } from '#lib/app/market.svelte.ts';
	import { fill, t } from '#lib/app/texts.ts';
	import CopySteppers from './CopySteppers.svelte';
	import ItemGrid from './ItemGrid.svelte';

	let { picking, onDone, onClose }: { picking: 'want' | 'give' | undefined; onDone: (items: Chosen[]) => void; onClose: () => void } = $props();

	// kept while the popup slides out
	let shown = $state<'want' | 'give'>('want');
	let chosen = $state<Chosen[]>([]);
	let query = $state('');
	const search = debounced(() => query.trim());

	$effect(() => {
		if (!picking) return;
		shown = picking;
		untrack(() => {
			chosen = [];
			query = '';
		});
	});

	function toggle(item: Pickable) {
		if (chosen.some((c) => isSame(c, item))) chosen = chosen.filter((c) => !isSame(c, item));
		else if (chosen.length >= MAX_ITEMS_PER_TRADE_SIDE) toast.error(fill(t.market.maxPerSide, { max: MAX_ITEMS_PER_TRADE_SIDE }));
		// what i want has no copies of mine to limit it
		else chosen = [...chosen, { ...item, owned: shown === 'want' ? MAX_COPIES_PER_ITEM : item.owned, count: 1 }];
	}
</script>

<Popup opened={!!picking} onBackdropClick={onClose} inert={!picking}>
	{#if picking}
		<Page>
			<Navbar title={shown === 'want' ? t.market.youWant : t.market.youGive}>
				{#snippet left()}<Link onClick={onClose}>{t.common.cancel}</Link>{/snippet}
				{#snippet right()}
					{#if chosen.length > 0}<Link onClick={() => onDone(chosen)}>{fill(t.market.choose, { count: chosen.length })}</Link>{/if}
				{/snippet}
				{#snippet subnavbar()}
					<Searchbar value={query} onInput={(e: Event) => (query = (e.target as HTMLInputElement).value)} onClear={() => (query = '')} placeholder={t.market.search} />
				{/snippet}
			</Navbar>
			<CopySteppers {chosen} onCount={(item, count) => (chosen = chosen.map((c) => (isSame(c, item) ? { ...c, count } : c)))} />
			<ItemGrid
				list={shown === 'give' ? 'mine' : search.current ? 'everything' : 'wishlist'}
				query={search.current}
				{chosen}
				empty={search.current ? t.common.nothingFound : shown === 'give' ? t.market.emptyTroco : t.market.wishlistEmpty}
				onPick={toggle}
			/>
		</Page>
	{/if}
</Popup>
