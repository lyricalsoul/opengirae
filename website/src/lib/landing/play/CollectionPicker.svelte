<script lang="ts">
	import { onMount } from 'svelte';
	import { page } from '$app/state';
	import { fill, plural, type Locale } from '@girae/i18n';
	import { debounced } from '$lib/debounced.svelte';
	import { HTML_LANG, type SiteTexts } from '$lib/i18n';
	import { createPaginatedList } from '$lib/paginatedList.svelte';
	import { telegramTrpc } from '$lib/trpc/telegramClient';

	type Collection = { id: number; name: string; imageUrl: string | null; categoryName: string; cardCount: number };
	// it opens when it's put on the page, and `onclose` is for taking it off
	let { onpick, onclose }: { onpick: (collection: Collection) => void; onclose: () => void } = $props();
	const locale = $derived(page.data.locale as Locale);
	const t = $derived((page.data.site as SiteTexts).prestige);
	const num = (n: number) => n.toLocaleString(HTML_LANG[locale]);

	let query = $state('');
	const search = debounced(() => query.trim());
	const list = createPaginatedList<Collection, { rows: Collection[]; total: number }>(
		(offset) => telegramTrpc.telegram.prestige.collections.query({ query: search.current || undefined, limit: 25, offset }),
		(collection) => collection.id,
	);
	$effect(() => {
		void search.current;
		void list.reset();
	});

	let dialog = $state<HTMLDialogElement>();
	onMount(() => dialog?.showModal());
</script>

<dialog bind:this={dialog} {onclose} aria-labelledby="pick">
	<div class="head">
		<h2 id="pick">{t.pick}</h2>
		<button class="link" onclick={() => dialog?.close()}>{t.close}</button>
	</div>
	<input type="search" maxlength="100" placeholder={t.search} aria-label={t.search} bind:value={query} />
	<ul aria-busy={list.loading}>
		{#each list.items as collection (collection.id)}
			<li>
				<button onclick={() => { dialog?.close(); onpick(collection); }}>
					{#if collection.imageUrl}<img src={collection.imageUrl} alt="" loading="lazy" />{:else}<i></i>{/if}
					<span><b>{collection.name}</b>{collection.categoryName}, {fill(plural(locale, t.cards, collection.cardCount), { count: num(collection.cardCount) })}</span>
				</button>
			</li>
		{/each}
	</ul>
	{#if list.error}<p role="alert">{t.failed}</p>
	{:else if !list.loading && !list.items.length}<p>{t.noneFound}</p>
	{:else if list.hasMore}<button class="link" onclick={list.loadMore} disabled={list.loading}>{t.more}</button>{/if}
</dialog>

<style>
	.head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 1rem;
	}
	h2 {
		font-size: 1.5rem;
		line-height: 1.15;
	}
	ul {
		height: min(24rem, 50dvh);
		margin: 0.8rem 0 0.4rem;
		padding: 0;
		overflow-y: auto;
		list-style: none;
	}
	li button {
		display: flex;
		align-items: center;
		gap: 0.8rem;
		width: 100%;
		padding: 0.4rem 0;
		text-align: left;
	}
	li button:hover b {
		text-decoration: underline;
	}
	img,
	i {
		flex: none;
		width: 3.4rem;
		height: 3.4rem;
		border: 3px solid var(--ink);
		border-radius: 0.5rem;
		background: #fff;
		object-fit: cover;
	}
	span {
		min-width: 0;
		font-size: 0.9375rem;
		overflow-wrap: anywhere;
	}
	b {
		display: block;
		font-size: 1.0625rem;
		line-height: 1.2;
	}
</style>
