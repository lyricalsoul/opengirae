<script lang="ts">
	import { page } from '$app/state';
	import { fill, type Locale } from '@girae/i18n';
	import { HTML_LANG, localized, type SiteTexts } from '$lib/i18n';
	import type { CollectionPage } from '$lib/server/player/shelf';
	import { telegramTrpc } from '$lib/trpc/telegramClient';
	import { changes } from './act.svelte';
	import { hueOf } from './keys';
	import Pages from './Pages.svelte';
	import Tiles from './Tiles.svelte';

	let { collection: c }: { collection: CollectionPage } = $props();
	const locale = $derived(page.data.locale as Locale);
	const t = $derived((page.data.site as SiteTexts).cards);
	const num = (n: number) => n.toLocaleString(HTML_LANG[locale]);
	const [bg, on, small] = $derived(hueOf(c.hue));
	const act = changes(() => t.failed);

	const toggleGoal = () => act.run(async () => {
		const { goalAdd, goalRemove } = telegramTrpc.telegram[c.kind];
		await (c.isGoal ? goalRemove : goalAdd).mutate({ id: c.id });
	});
</script>

<section class="room" style="--cat:{bg};--on:{on};--small:{small}">
	<div class="head">
		<div class="name">
			<a href="{localized('/beta/cards', locale)}?categoria={c.category.key}">{c.category.name}</a>
			<h1 class="title">{c.name}</h1>
		</div>
		<div class="far">
			<b>{fill(t.progress, { owned: num(c.owned), total: num(c.total) })}</b>
			<div class="bar" aria-hidden="true"><i style="width:{(100 * c.owned) / Math.max(1, c.total)}%"></i></div>
		</div>
		<div class="do">
			{#if c.missing || c.owned < c.total}<a href={c.missing ? page.url.pathname : '?faltam=1'}>{c.missing ? t.showAll : t.onlyMissing}</a>{/if}
			<button class="btn" onclick={toggleGoal} disabled={act.busy}>{c.isGoal ? t.removeGoal : t.addGoal}</button>
		</div>
	</div>
	<p class="said" role="status">{act.said}</p>
	{#if c.items.rows.length}<Tiles items={c.items.rows} slots />{:else}<p class="nothing">{t.none.missing}</p>{/if}
	<Pages of={c.items} />
</section>

<style>
	.room {
		--sticker: none;
		min-height: calc(100svh - var(--bar));
		padding: 1.6rem var(--gut) 3rem;
		background: var(--cat);
		color: var(--small);
	}
	.head {
		display: flex;
		flex-wrap: wrap;
		align-items: flex-end;
		gap: 0.75rem 2rem;
		margin-bottom: 1.5rem;
	}
	.name {
		max-width: 100%;
	}
	h1 {
		color: var(--on);
		padding-right: 0.1em;
	}
	a {
		display: inline-flex;
		align-items: center;
		min-height: 2.75rem;
		font-weight: 700;
	}
	.far {
		width: 16rem;
		padding-bottom: 0.4rem;
	}
	.bar {
		height: 1rem;
		margin-top: 0.25rem;
		overflow: hidden;
		border: 3px solid var(--ink);
		border-radius: 0.5rem;
		background: #fff;
	}
	.bar i {
		display: block;
		height: 100%;
		background: var(--ink);
	}
	.do {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.5rem 1.4rem;
		margin-left: auto;
	}
	.said,
	.nothing {
		max-width: none;
		font-weight: 700;
	}
	.said:not(:empty) {
		margin-bottom: 1rem;
	}
	.room :focus-visible {
		outline-color: var(--on);
	}
	@media (max-width: 820px) {
		.room {
			padding-top: 0.6rem;
		}
		.far {
			width: 100%;
		}
		.do {
			margin: 0;
		}
		.btn {
			min-height: 2.9rem;
			font-size: 1.0625rem;
		}
	}
</style>
