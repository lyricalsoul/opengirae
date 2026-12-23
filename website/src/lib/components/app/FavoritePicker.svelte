<script lang="ts" module>
	export type FavoriteEntry = { id: number; name: string; artistName: string; artworkUrl: string | null };
	export type FavoriteType = 'album' | 'single';
</script>

<script lang="ts">
	import { untrack } from 'svelte';
	import { Page, Navbar, Link, Searchbar, List, ListItem, ListButton, Popup, Preloader } from 'konsta/svelte';
	import { bgImage } from '$lib/css';
	import { telegramTrpc } from '$lib/trpc/telegramClient';
	import { createPaginatedList } from '$lib/paginatedList.svelte';
	import InfiniteScrollSentinel from './InfiniteScrollSentinel.svelte';
	import LoadError from './LoadError.svelte';

	let {
		type,
		selected,
		onPick,
		onClose,
	}: {
		type: FavoriteType | undefined;
		selected: FavoriteEntry | null;
		onPick: (entry: FavoriteEntry | null) => void;
		onClose: () => void;
	} = $props();

	const PAGE_SIZE = 25;

	// kept while the popup slides out
	let shownType = $state<FavoriteType>('album');
	let query = $state('');

	const entries = createPaginatedList<FavoriteEntry, { rows: FavoriteEntry[]; total: number }>((offset) =>
		telegramTrpc.telegram.inventory.myDiscoteca.query({ type: shownType, query: query.trim() || undefined, limit: PAGE_SIZE, offset }),
	);

	$effect(() => {
		if (!type) return;
		shownType = type;
		untrack(() => {
			query = '';
			entries.items = [];
			entries.reset();
		});
	});

	let searchDebounce: ReturnType<typeof setTimeout>;
	function search(value: string) {
		query = value;
		clearTimeout(searchDebounce);
		searchDebounce = setTimeout(entries.reset, 300);
	}

	function pick(entry: FavoriteEntry | null) {
		onPick(entry);
		onClose();
	}
</script>

<Popup opened={!!type} onBackdropClick={onClose} inert={!type}>
	<Page>
		<Navbar title={shownType === 'album' ? 'Álbum favorito' : 'Música favorita'}>
			{#snippet right()}
				<Link onClick={onClose}>Fechar</Link>
			{/snippet}
			{#snippet subnavbar()}
				<Searchbar value={query} onInput={(e: Event) => search((e.target as HTMLInputElement).value)} onClear={() => search('')} placeholder="Pesquisar por nome ou artista..." />
			{/snippet}
		</Navbar>

		{#if selected}
			<List strong outline>
				<ListButton onClick={() => pick(null)} colors={{ textIos: 'text-red-500', textMaterial: 'text-red-500' }}>
					{shownType === 'album' ? 'Remover álbum favorito' : 'Remover música favorita'}
				</ListButton>
			</List>
		{/if}

		{#if entries.resetLoading && entries.items.length === 0}
			<div class="flex justify-center p-8"><Preloader /></div>
		{:else if entries.error && entries.items.length === 0}
			<LoadError onRetry={entries.reset} />
		{:else if entries.items.length === 0}
			<div class="p-8 text-center text-black/55 dark:text-white/55">
				{#if query.trim()}
					Nada encontrado.
				{:else if shownType === 'album'}
					Você ainda não tem nenhum álbum. Use /girar na bot pra conseguir um!
				{:else}
					Você ainda não tem nenhuma música. Use /girar na bot pra conseguir uma!
				{/if}
			</div>
		{:else}
			<List strong outline>
				{#each entries.items as entry (entry.id)}
					<ListItem link chevron={false} title={entry.name} subtitle={entry.artistName} after={entry.id === selected?.id ? 'Atual' : ''} onClick={() => pick(entry)}>
						{#snippet media()}
							<div class="h-12 w-12 rounded-lg bg-black/10 bg-cover bg-center dark:bg-white/10" style={entry.artworkUrl ? bgImage(entry.artworkUrl) : ''}></div>
						{/snippet}
					</ListItem>
				{/each}
			</List>
			<InfiniteScrollSentinel disabled={entries.items.length >= entries.total} loading={entries.loading} onIntersect={entries.loadMore} />
		{/if}
	</Page>
</Popup>
