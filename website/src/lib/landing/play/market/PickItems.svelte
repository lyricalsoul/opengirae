<script lang="ts" module>
	import type { Chosen, Thing } from './items.svelte';

	export type Pickable = Thing & { owned: number };
	// `search`: it only lists what is searched for
	export type Source = { text: string; empty: string; search?: string; load: (asked: { query?: string; offset: number }) => Promise<{ rows: Pickable[]; total: number }> };
</script>

<script lang="ts">
	import type { Snippet } from 'svelte';
	import { page } from '$app/state';
	import { MAX_COPIES_PER_ITEM } from '@girae/database/tradeRules';
	import { fill, type Locale } from '@girae/i18n';
	import { debounced } from '#lib/debounced.svelte.ts';
	import { localized, type SiteTexts } from '#lib/i18n.ts';
	import { createPaginatedList } from '#lib/paginatedList.svelte.ts';
	import Item from './Item.svelte';
	import { isSame, rowKey } from './items.svelte';

	// the list to pick from. it starts over when it's put on the page again, so whoever uses it gives each list a {#key}
	let { title, search, sources, chosen, ontoggle, oncount, done, copies = false, children }: {
		title: string; search: string; sources: Source[]; chosen: Chosen[]; ontoggle: (item: Pickable) => void;
		// undefined: one copy of each and nothing to change
		oncount?: { max: (item: Chosen) => number; set: (item: Chosen, count: number) => void };
		done?: { text: string; run: () => void };
		// says how many the player has
		copies?: boolean; children?: Snippet;
	} = $props();
	const locale = $derived(page.data.locale as Locale);
	const t = $derived((page.data.site as SiteTexts).market);

	// undefined until a list is chosen: then it's the first one that has something
	let asked = $state<number>();
	let empty = $state(0);
	const at = $derived(asked ?? empty);
	let query = $state('');
	const settled = debounced(() => query.trim());
	const source = $derived(sources[at]!);
	const list = createPaginatedList<Pickable, { rows: Pickable[]; total: number }>((offset) => source.load({ query: settled.current || undefined, offset }), rowKey, ({ rows }) => {
		if (!rows.length && !settled.current && asked === undefined && empty < sources.length - 1) empty++;
	});
	$effect(() => {
		void [settled.current, at];
		void list.reset();
	});
	const most = (item: Chosen) => Math.min(MAX_COPIES_PER_ITEM, oncount?.max(item) ?? 1);
</script>

<div class="picker">
	<h2>{title}</h2>
	{@render children?.()}
	{#if chosen.length && oncount}
		<ul class="chosen">
			{#each chosen as item (rowKey(item))}
				<li>
					<b>{item.name}</b>
					{#if most(item) > 1}
						<button onclick={() => oncount.set(item, item.count - 1)} disabled={item.count <= 1} aria-label={fill(t.fewer, { name: item.name })}>−</button>
						<output>{item.count}</output>
						<button onclick={() => oncount.set(item, item.count + 1)} disabled={item.count >= most(item)} aria-label={fill(t.extra, { name: item.name })}>+</button>
					{/if}
					<button class="link" onclick={() => ontoggle(item)} aria-label={fill(t.drop, { name: item.name })}>{t.remove}</button>
				</li>
			{/each}
		</ul>
	{/if}
	<input type="search" maxlength="100" placeholder={search} aria-label={search} bind:value={query} />
	{#if sources.length > 1}
		<div class="kinds">{#each sources as { text }, i (i)}<button aria-pressed={i === at} onclick={() => (asked = i)}>{text}</button>{/each}</div>
	{/if}
	<ul class="grid" aria-busy={list.loading}>
		{#each list.items as item (rowKey(item))}
			<li><button aria-pressed={chosen.some((c) => isSame(c, item))} onclick={() => ontoggle(item)}><Item {item} />{item.name}{#if copies}<small>{item.owned}x</small>{/if}</button></li>
		{/each}
	</ul>
	{#if list.error}<p role="alert">{t.failed}</p>
	{:else if !list.loading && !list.items.length}<p>{settled.current ? fill(t.noneFound, { query: settled.current }) : (source.search ?? source.empty)}</p>
	{:else if list.hasMore}<button class="link" onclick={list.loadMore} disabled={list.loading}>{t.more}</button>{/if}
	{#if done}<button class="btn pink done-here" onclick={done.run}>{done.text}</button>{/if}
</div>

<style>
	.picker {
		padding-bottom: 1rem;
	}
	h2 {
		margin-bottom: 0.8rem;
		font-size: 1.4rem;
	}
	ul {
		padding: 0;
		list-style: none;
	}
	.chosen li {
		display: flex;
		align-items: center;
		gap: 0.6rem;
		font-size: 1rem;
	}
	.chosen b {
		flex: 1;
		min-width: 0;
		overflow-wrap: anywhere;
		line-height: 1.2;
	}
	.chosen button:not(.link) {
		width: 2.5rem;
		height: 2.5rem;
		border: 3px solid var(--fg);
		border-radius: 0.5rem;
		font-weight: 900;
		line-height: 1;
	}
	.chosen button:disabled {
		opacity: 0.4;
	}
	output {
		min-width: 1.5rem;
		font-weight: 800;
		text-align: center;
	}
	.kinds {
		display: flex;
		flex-wrap: wrap;
		gap: 0 1.3rem;
		margin-top: 0.5rem;
	}
	.kinds button {
		min-height: 2.75rem;
		font-weight: 700;
		font-size: 1.05rem;
	}
	.kinds button[aria-pressed='true'] {
		box-shadow: inset 0 -4px 0 0 var(--magenta);
	}
	.grid {
		display: grid;
		grid-template-columns: repeat(4, minmax(0, 1fr));
		gap: 1rem 0.8rem;
		/* room for the medals and the burst, which a list that scrolls cuts off */
		margin: 0 -1.2rem;
		max-height: 36rem;
		padding: 1.4rem 1.6rem;
		overflow-y: auto;
	}
	.grid button {
		display: block;
		width: 100%;
		font-weight: 700;
		font-size: 0.9375rem;
		line-height: 1.15;
		text-align: left;
		overflow-wrap: anywhere;
	}
	small {
		display: block;
		font-weight: 600;
		font-size: inherit;
	}
	.grid button > :global(.item) {
		margin-bottom: 0.35rem;
	}
	.grid button[aria-pressed='true'] > :global(.item) {
		outline: 5px solid var(--magenta);
		outline-offset: 1px;
		border-radius: 0.6rem;
	}
	.done-here {
		display: none;
	}
	@media (max-width: 1100px) {
		.grid {
			grid-template-columns: repeat(3, minmax(0, 1fr));
		}
	}
	@media (max-width: 820px) {
		.picker {
			padding-bottom: 5rem;
		}
		.grid {
			max-height: none;
			overflow: visible;
			margin: 1rem 0;
			padding: 0;
		}
		.done-here {
			position: fixed;
			left: 1.25rem;
			right: 1.25rem;
			bottom: calc(var(--bottom) + 1rem);
			z-index: 2;
			display: flex;
			justify-content: center;
		}
	}
</style>
