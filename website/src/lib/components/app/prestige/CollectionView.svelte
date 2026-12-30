<script lang="ts">
	import { BlockFooter, BlockTitle, List, ListItem, Navbar, NavbarBackLink, Page, Preloader, Searchbar } from 'konsta/svelte';
	import { shownEffect } from '@girae/database/prestigeRules';
	import { bgImage } from '#lib/css.ts';
	import { debounced } from '#lib/debounced.svelte.ts';
	import { createPaginatedList } from '#lib/paginatedList.svelte.ts';
	import { telegramTrpc } from '#lib/trpc/telegramClient.ts';
	import { toast } from '#lib/stores/toast.svelte.ts';
	import { fill, num, pick, t } from '#lib/app/texts.ts';
	import InfiniteScrollSentinel from '../InfiniteScrollSentinel.svelte';
	import LoadError from '../LoadError.svelte';
	import type { Shop } from './PrestigeShop.svelte';

	let { shop, onBack, onPicked }: { shop: Shop; onBack: () => void; onPicked: () => void } = $props();

	type Collection = { id: number; name: string; imageUrl: string | null; categoryName: string; cardCount: number };

	let query = $state('');
	const search = debounced(() => query.trim());
	const list = createPaginatedList<Collection, { rows: Collection[]; total: number }>(
		(offset) => telegramTrpc.telegram.prestige.collections.query({ query: search.current || undefined, limit: 25, offset }),
		(collection) => collection.id,
	);
	$effect(() => {
		search.current;
		list.reset();
	});

	let saving = false;
	async function choose(id: number) {
		if (saving) return;
		saving = true;
		try {
			await telegramTrpc.telegram.prestige.setCollection.mutate({ id });
			onPicked();
		} catch {
			toast.error(t.common.saveFailed);
		} finally {
			saving = false;
		}
	}
</script>

{#snippet cover(url: string | null)}
	<div class="h-12 w-12 rounded-lg bg-black/10 bg-cover bg-center dark:bg-white/10" style={url ? bgImage(url) : ''}></div>
{/snippet}

<Page class="pb-safe-24">
	<Navbar title={t.prestige.upgrades.boost.name}>
		{#snippet left()}<NavbarBackLink text={t.store.title} onclick={onBack} />{/snippet}
		{#snippet subnavbar()}
			<Searchbar value={query} onInput={(e: Event) => (query = (e.target as HTMLInputElement).value)} onClear={() => (query = '')} placeholder={t.prestige.searchCollection} />
		{/snippet}
	</Navbar>
	<BlockFooter class="mt-4!">{fill(t.prestige.showsUp, { times: shownEffect('boost', shop.levels.boost, shop) })}</BlockFooter>

	{#if shop.boosted && !search.current}
		<BlockTitle>{t.prestige.chosen}</BlockTitle>
		<List strong outline>
			<ListItem title={shop.boosted.name}>
				{#snippet media()}{@render cover(shop.boosted!.imageUrl)}{/snippet}
			</ListItem>
		</List>
	{/if}

	{#if list.resetLoading}
		<div class="flex justify-center p-8"><Preloader /></div>
	{:else if list.error && list.items.length === 0}
		<LoadError onRetry={list.reset} />
	{:else if list.items.length === 0}
		<div class="p-8 text-center text-black/55 dark:text-white/55">{t.common.nothingFound}</div>
	{:else}
		<List strong outline>
			{#each list.items as collection (collection.id)}
				<ListItem link title={collection.name} subtitle={`${collection.categoryName} · ${fill(pick(t.prestige.cards, collection.cardCount), { count: num(collection.cardCount) })}`} onClick={() => choose(collection.id)}>
					{#snippet media()}{@render cover(collection.imageUrl)}{/snippet}
				</ListItem>
			{/each}
		</List>
		<InfiniteScrollSentinel {list} />
	{/if}
</Page>
