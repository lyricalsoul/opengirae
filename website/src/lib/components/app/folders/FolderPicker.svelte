<script lang="ts">
	import { untrack } from 'svelte';
	import { Link, Navbar, Page, Popup, Preloader, Searchbar } from 'konsta/svelte';
	import { MAX_FOLDER_ITEMS } from '@girae/database/folderRules';
	import { telegramTrpc } from '#lib/trpc/telegramClient.ts';
	import { createPaginatedList } from '#lib/paginatedList.svelte.ts';
	import { debounced } from '#lib/debounced.svelte.ts';
	import { toast } from '#lib/stores/toast.svelte.ts';
	import { refusal, type OpenFolder } from '#lib/app/folders.ts';
	import { wordsFor, type WishItem } from '#lib/app/shelf.svelte.ts';
	import { fill, t } from '#lib/app/texts.ts';
	import CategoryFilter from '../CategoryFilter.svelte';
	import InfiniteScrollSentinel from '../InfiniteScrollSentinel.svelte';
	import LoadError from '../LoadError.svelte';
	import PickTile from '../PickTile.svelte';

	let { opened, folder, onClose, onAdded }: { opened: boolean; folder: OpenFolder; onClose: () => void; onAdded: (items: WishItem[]) => void } = $props();

	const PAGE_SIZE = 40;
	let query = $state('');
	const search = debounced(() => query.trim());
	let categories = $state<{ id: number; name: string; emoji: string }[]>([]);
	let category = $state<number>();
	let chosen = $state<WishItem[]>([]);
	let busy = $state(false);
	const inside = $derived(new Set(folder.items.map((i) => i.id)));

	const list = createPaginatedList<WishItem, { rows: WishItem[]; total: number }>(
		(offset) => {
			const page = { query: search.current || undefined, limit: PAGE_SIZE, offset };
			return folder.kind === 'cards' ? telegramTrpc.telegram.cards.search.query({ ...page, categoryId: category }) : telegramTrpc.telegram.discoteca.search.query(page);
		},
		(item) => item.id,
	);

	$effect(() => {
		if (!opened) return;
		untrack(() => {
			chosen = [];
			query = '';
			category = undefined;
			if (folder.kind === 'cards' && categories.length === 0) telegramTrpc.telegram.cards.categories.query({ of: 'all' }).then((result) => (categories = result)).catch(() => {});
		});
	});

	$effect(() => {
		search.current; category;
		if (opened) untrack(list.reset);
	});

	function toggle(item: WishItem) {
		if (chosen.some((c) => c.id === item.id)) chosen = chosen.filter((c) => c.id !== item.id);
		else if (inside.size + chosen.length >= MAX_FOLDER_ITEMS) toast.error(refusal('full'));
		else chosen = [...chosen, item];
	}

	async function add() {
		busy = true;
		try {
			const result = await telegramTrpc.telegram.folders.add.mutate({ id: folder.id, ids: chosen.map((c) => c.id) });
			if (result.ok) onAdded(chosen);
			else toast.error(refusal(result.reason));
		} catch {
			toast.error(t.common.saveFailed);
		} finally {
			busy = false;
		}
	}
</script>

<Popup {opened} onBackdropClick={onClose} inert={!opened}>
	{#if opened}
		<Page>
			<Navbar title={t.folders.addTitle}>
				{#snippet left()}<Link onClick={onClose}>{t.common.cancel}</Link>{/snippet}
				{#snippet right()}
					{#if chosen.length > 0}<Link class={busy ? 'pointer-events-none opacity-40' : ''} onClick={add}>{fill(t.folders.addCount, { count: chosen.length })}</Link>{/if}
				{/snippet}
				{#snippet subnavbar()}
					<Searchbar value={query} onInput={(e: Event) => (query = (e.target as HTMLInputElement).value)} onClear={() => (query = '')} placeholder={wordsFor(folder.kind).searchAny} />
				{/snippet}
			</Navbar>
			<CategoryFilter {categories} bind:value={category} />
			{#if list.resetLoading && list.items.length === 0}
				<div class="flex justify-center p-8"><Preloader /></div>
			{:else if list.error && list.items.length === 0}
				<LoadError onRetry={list.reset} />
			{:else if list.items.length === 0}
				<div class="p-8 text-center text-black/55 dark:text-white/55">{t.common.nothingFound}</div>
			{:else}
				<div class="grid grid-cols-3 items-start gap-3 px-4 py-2 sm:grid-cols-5">
					{#each list.items as item (item.id)}
						<PickTile {item} picked={chosen.some((c) => c.id === item.id)} disabled={inside.has(item.id)} note={inside.has(item.id) ? t.folders.inside : (item.artistName ?? '')} onPick={() => toggle(item)} />
					{/each}
				</div>
				<InfiniteScrollSentinel {list} />
			{/if}
		</Page>
	{/if}
</Popup>
