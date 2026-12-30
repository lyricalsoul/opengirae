<script lang="ts" generics="T extends { id: number; name: string; imageUrl: string | null }">
	import { onMount } from 'svelte';
	import { page } from '$app/state';
	import { debounced } from '#lib/debounced.svelte.ts';
	import type { SiteTexts } from '#lib/i18n.ts';
	import { createPaginatedList } from '#lib/paginatedList.svelte.ts';
	import { thumbOf } from './keys';

	// it opens when it's put on the page, and `onclose` is for taking it off
	let { title, search, none, below, load, remove, onpick, onclose }: {
		title: string; search: string; none: string;
		below: (row: T) => string | null;
		load: (opts: { query?: string; limit: number; offset: number }) => Promise<{ rows: T[]; total: number }>;
		// a way to choose nothing, if there is one
		remove?: { text: string; run: () => void };
		onpick: (row: T) => void; onclose: () => void;
	} = $props();
	const t = $derived((page.data.site as SiteTexts).prestige);

	let query = $state('');
	const settled = debounced(() => query.trim());
	const list = createPaginatedList<T, { rows: T[]; total: number }>((offset) => load({ query: settled.current || undefined, limit: 25, offset }), (row) => row.id);
	$effect(() => {
		void settled.current;
		void list.reset();
	});

	let dialog = $state<HTMLDialogElement>();
	onMount(() => dialog?.showModal());
	const done = (work: () => void) => {
		dialog?.close();
		work();
	};
</script>

<dialog bind:this={dialog} {onclose} aria-labelledby="pick">
	<div class="head">
		<h2 id="pick">{title}</h2>
		<button class="link" onclick={() => dialog?.close()}>{t.close}</button>
	</div>
	<input type="search" maxlength="100" placeholder={search} aria-label={search} bind:value={query} />
	<ul aria-busy={list.loading}>
		{#each list.items as row (row.id)}
			<li>
				<button onclick={() => done(() => onpick(row))}>
					{#if row.imageUrl?.endsWith('.mp4')}<video src={row.imageUrl} muted autoplay loop playsinline disablepictureinpicture aria-hidden="true"></video>{:else if row.imageUrl}<img src={thumbOf(row.imageUrl)} alt="" loading="lazy" />{:else}<i></i>{/if}
					<span><b>{row.name}</b>{below(row) ?? ''}</span>
				</button>
			</li>
		{/each}
	</ul>
	{#if list.error}<p role="alert">{t.failed}</p>
	{:else if !list.loading && !list.items.length}<p>{none}</p>
	{:else if list.hasMore}<button class="link" onclick={list.loadMore} disabled={list.loading}>{t.more}</button>{/if}
	{#if remove}<button class="link" onclick={() => done(remove.run)}>{remove.text}</button>{/if}
</dialog>

<style>
	.head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 1rem;
	}
	.link + .link {
		margin-left: 1.25rem;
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
	video,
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
