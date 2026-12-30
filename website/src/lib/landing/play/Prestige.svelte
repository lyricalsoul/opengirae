<script lang="ts">
	import { tick } from 'svelte';
	import { page } from '$app/state';
	import { ASCENSION_WAIT_DAYS, POINTS_FOR_FIRST, pointsFor, shownEffect, UPGRADE_IDS, UPGRADES, upgradeEffect, upgradePrice, type UpgradeId } from '@girae/database/prestigeRules';
	import { fill, plural, type Locale } from '@girae/i18n';
	import { HTML_LANG, localized, type SiteTexts } from '#lib/i18n.ts';
	import type { AscensionState, PrestigeShop, StepOf } from '#lib/server/player/prestige.ts';
	import { telegramTrpc } from '#lib/trpc/telegramClient.ts';
	import { changes } from './act.svelte';
	import CollectionPicker from './CollectionPicker.svelte';
	import { HUES } from './keys';

	let { shop, ascension }: { shop: PrestigeShop; ascension: AscensionState } = $props();
	const locale = $derived(page.data.locale as Locale);
	const t = $derived((page.data.site as SiteTexts).prestige);
	const num = (n: number) => n.toLocaleString(HTML_LANG[locale]);
	// the same day for the server and the browser, wherever they are
	const day = (at: number) => new Date(at).toLocaleDateString(HTML_LANG[locale], { day: 'numeric', month: 'long', timeZone: 'America/Sao_Paulo' });

	const ascendHref = $derived(localized('/beta/loja/prestigio/ascender', locale));
	const left = (step: StepOf<'waiting'>) => step.members.filter((m) => m.is === 'waiting').length;
	function why({ reason, other, until, missing }: StepOf<'no'>) {
		if (reason === 'poor') return fill(t.poor, { first: num(POINTS_FOR_FIRST), points: num(missing) });
		return fill(t.refusals[reason][other ? 'other' : 'mine'] as '{name}{date}', { name: other?.name ?? '', date: until ? day(until) : '' });
	}

	const value = (id: UpgradeId, level: number) => fill(t.upgrades[id].value as '{value}', { value: num(shownEffect(id, level, shop)) });
	// a draw limit can have any size, and three long totals don't fit side by side: those say what each level adds
	const isLong = (id: UpgradeId) => id === 'drawLimit' && shop.maxDraws >= 1_000;
	const isHuge = (id: UpgradeId) => id === 'drawLimit' && shop.maxDraws >= 10_000;
	const step = (id: UpgradeId, level: number) => (isLong(id) ? `+${num(upgradeEffect(id, level))}` : value(id, level));
	const priceOf = (id: UpgradeId) => upgradePrice(id, shop.levels[id]);

	type Design = PrestigeShop['designs'][number];
	// what the dialog asks about, with the level or price that was on the page
	let asked = $state.raw<{ upgrade: UpgradeId; level: number; price: number } | { design: Design; price: number }>();
	let dialog = $state<HTMLDialogElement>();
	let picking = $state(false);
	const act = changes(() => t.failed);

	let preview = $state.raw<{ of: number; url?: string }>();
	async function ask(what: typeof asked) {
		asked = what;
		// what it asks has to be there first, or the focus goes to the whole box
		await tick();
		dialog?.showModal();
	}
	function askDesign(design: Design) {
		void ask({ design, price: design.price });
		if (preview?.of === design.id && preview.url) return;
		preview = undefined;
		void telegramTrpc.telegram.store.preview.query({ itemId: design.id }).then((made) => made?.url, () => undefined)
			.then((url) => { if (asked && 'design' in asked && asked.design.id === design.id) preview = { of: design.id, url }; });
	}
	const buy = () => {
		dialog?.close();
		const what = asked;
		if (!what) return;
		void act.run(async () => {
			const { prestige } = telegramTrpc.telegram;
			if ('design' in what) {
				const result = await prestige.buyDesign.mutate({ id: what.design.id, price: what.price });
				return result.ok ? fill(t.designs.done, { name: what.design.title }) : t.notSold;
			}
			const result = await prestige.buy.mutate({ id: what.upgrade, level: what.level });
			if (!result.ok) return t.notSold;
			if (what.upgrade === 'boost' && !shop.boosted) picking = true;
			return fill(t.done, { level: what.level + 1, name: t.upgrades[what.upgrade].name });
		});
	};
	const pick = ({ id, name }: { id: number; name: string }) => act.run(async () => {
		await telegramTrpc.telegram.prestige.setCollection.mutate({ id });
		return fill(t.picked, { name });
	});
</script>

<p class={{ said: true, empty: !act.said }} role="status">{act.said}</p>

<div class="blocks">
	<section class="mine">
		<h1 class="title">{t.title}</h1>
		<strong>{num(shop.prestige)}</strong>
		<div class="about">
			{#if ascension.state === 'waiting'}
				<p>{fill(plural(locale, t.waitingFor, left(ascension)), { count: left(ascension) })}</p>
			{:else if ascension.state === 'done'}
				<p>{fill(t.refusals.recent.mine, { date: day(ascension.again) })}</p>
			{:else}
				<p>{ascension.state === 'can' ? fill(t.now, { prestige: num(ascension.prestige) }) : why(ascension)}</p>
				{#if ascension.state === 'can' || ascension.reason === 'poor'}
					<div class="bar" aria-hidden="true"><i style="width: {Math.max(2, ascension.part * 100)}%"></i></div>
					{#if ascension.state === 'can'}<p class="small">{fill(t.missing, { points: num(ascension.missing), next: num(ascension.prestige + 1) })}</p>{/if}
				{/if}
			{/if}
		</div>
		{#if ascension.state === 'can' || ascension.state === 'waiting'}<a class="btn" href={ascendHref}>{ascension.state === 'can' ? t.ascend : t.seeRequest}</a>{/if}
	</section>

	{#each UPGRADE_IDS as id, i (id)}
		{const level = $derived(shop.levels[id])}
		{const price = $derived(priceOf(id))}
		<section class="upgrade" style="--cat: {HUES[i]![0]}; --on: {HUES[i]![1]}; --next: {HUES[i]![0] === '#ffc530' ? '#fff' : 'var(--yellow)'}">
			<h2 class="title">{t.upgrades[id].name}</h2>
			<p class={{ now: true, huge: isHuge(id) }}><b>{isHuge(id) ? shop.maxDraws.toLocaleString(HTML_LANG[locale], { notation: 'compact' }) : value(id, level)}</b> {t.upgrades[id].unit}</p>
			{#if id === 'boost' && level}
				<p class="chosen">{#if shop.boosted}<b>{shop.boosted.name}</b>{/if}<button class="link" disabled={act.busy} onclick={() => (picking = true)}>{shop.boosted ? t.change : t.pick}</button></p>
			{/if}
			<ol>
				{#each UPGRADES[id].levels as _, k (k)}
					<li class={{ next: k === level }}>
						{#if k < level}<s>{step(id, k + 1)}</s><span class="sr">{t.bought}</span>{:else}<b>{step(id, k + 1)}</b>{num(upgradePrice(id, k)!)}{/if}
					</li>
				{/each}
			</ol>
			<div class="buy">
				{#if price === undefined}<b>{t.last}</b>
				{:else if price > shop.prestige}<b><span class="long">{fill(plural(locale, t.shortOf, price - shop.prestige), { count: num(price - shop.prestige) })}</span><span class="brief">{fill(plural(locale, t.short, price - shop.prestige), { count: num(price - shop.prestige) })}</span></b>
				{:else}<button class="btn" disabled={act.busy} aria-label="{t.upgrades[id].name}: {fill(t.buyFor, { price: num(price) })}" onclick={() => ask({ upgrade: id, level, price })}><span class="long">{fill(t.buyFor, { price: num(price) })}</span><span class="brief">{t.buy}</span></button>{/if}
			</div>
		</section>
	{/each}
</div>

{#if shop.designs.length}
	<section class="designs">
		<div>
			<h2 class="title">{t.designs.title}</h2>
			<p>{t.designs.about}</p>
		</div>
		<ul>
			{#each shop.designs as design (design.id)}
				<li>
					{#snippet shown()}<img src={design.itemURL} alt="" loading="lazy" /><b>{design.title}</b><span>{design.owned ? t.designs.owned : fill(t.price, { price: num(design.price) })}</span>{/snippet}
					{#if design.owned}<a href="{localized('/beta/loja/visuais', locale)}?ver=seus">{@render shown()}</a>
					{:else}<button disabled={act.busy} onclick={() => askDesign(design)}>{@render shown()}</button>{/if}
				</li>
			{/each}
		</ul>
	</section>
{/if}

<section class="help">
	<div>
		<h2 class="title">{t.help.what.title}</h2>
		<p>{t.help.what.text}</p>
	</div>
	<div>
		<h2 class="title">{t.help.how.title}</h2>
		<p>{t.help.how.text}</p>
		<dl>
			{#each [1, 2, 3, 4] as prestige (prestige)}<div><dt>{fill(t.help.how.points, { points: num(pointsFor(prestige)) })}</dt><dd>{fill(t.price, { price: prestige })}</dd></div>{/each}
		</dl>
	</div>
	<div>
		<h2 class="title">{t.help.before.title}</h2>
		<p>{fill(t.help.before.text, { days: ASCENSION_WAIT_DAYS })}</p>
	</div>
</section>

<dialog bind:this={dialog} aria-labelledby="ask">
	{#if asked}
		{const short = $derived(asked.price - shop.prestige)}
		{#if 'design' in asked}
			{const design = $derived(asked.design)}
			<div class={{ picture: true, waiting: preview?.of !== design.id }}><img src={(preview?.of === design.id && preview.url) || design.itemURL} alt={preview?.url ? fill(t.designs.preview, { name: design.title }) : ''} /></div>
			{#if preview?.of === design.id && !preview.url}<p>{(page.data.site as SiteTexts).store.previewFailed}</p>{/if}
			<h2 id="ask">{fill(t.askDesign, { name: design.title })}</h2>
		{:else}
			<h2 id="ask">{fill(t.askUpgrade, { name: t.upgrades[asked.upgrade].name, level: asked.level + 1 })}</h2>
			<p>{fill(t.from, { before: value(asked.upgrade, asked.level), after: value(asked.upgrade, asked.level + 1), unit: t.upgrades[asked.upgrade].unit })}</p>
		{/if}
		<p><b>{fill(t.price, { price: num(asked.price) })}</b></p>
		<p>{short > 0 ? fill(plural(locale, t.shortOf, short), { count: num(short) }) : t.kept}</p>
		<div class="row">
			{#if short > 0}<button class="btn" onclick={() => dialog?.close()}>{t.close}</button>
			{:else}
				<button class="btn pink" onclick={buy}>{t.buy}</button>
				<button class="link" onclick={() => dialog?.close()}>{t.cancel}</button>
			{/if}
		</div>
	{/if}
</dialog>

{#if picking}<CollectionPicker onpick={pick} onclose={() => (picking = false)} />{/if}

<style>
	.said {
		max-width: none;
		padding: 0.8rem var(--gut);
		font-weight: 700;
	}
	.empty {
		padding: 0;
	}
	.blocks {
		display: grid;
		grid-template-columns: repeat(3, minmax(0, 1fr));
		gap: 3px;
		padding-bottom: 3px;
		background: var(--ink);
	}
	.blocks section {
		display: flex;
		flex-direction: column;
		padding: 1.3rem 1.5rem 1.4rem;
		color: var(--ink);
		/* the frame around it is made for white pages */
		--sticker: none;
	}
	.blocks > :nth-child(3n + 1) {
		padding-left: var(--gut);
	}
	.blocks > :nth-child(3n) {
		padding-right: var(--gut);
	}
	p {
		font-weight: 600;
	}
	.blocks .btn {
		align-self: start;
		min-height: 2.9rem;
		padding: 0 1.1rem;
		font-size: 1.1rem;
		white-space: nowrap;
	}

	.blocks .mine {
		background: var(--ink);
		color: #fff;
	}
	.mine .title {
		color: #fff;
		font-size: 2.4rem;
	}
	.mine strong {
		margin: 0.6rem 0 0.8rem;
		color: var(--yellow);
		font: italic 900 7rem / 0.85 'Girae Title', 'Girae Text', Arial, sans-serif;
		letter-spacing: -0.03em;
	}
	.bar {
		height: 1rem;
		margin: 0.7rem 0 0.4rem;
		overflow: hidden;
		border: 3px solid #fff;
		border-radius: 9rem;
	}
	.bar i {
		display: block;
		height: 100%;
		background: var(--yellow);
	}
	.small {
		font-size: 1rem;
	}
	.mine .btn {
		margin-top: 0.9rem;
	}

	.upgrade {
		background: var(--cat);
	}
	.upgrade .title {
		color: var(--on);
		font-size: 1.75rem;
	}
	.now {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		gap: 0 0.6rem;
		margin-top: 0.5rem;
		font-size: 1.0625rem;
	}
	.now b {
		font: italic 900 3.9rem / 1 'Girae Title', 'Girae Text', Arial, sans-serif;
	}
	.huge b {
		font-size: 2.9rem;
		line-height: 3.9rem;
		white-space: nowrap;
	}
	.chosen {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0 1rem;
	}
	.chosen b {
		min-width: 0;
		overflow-wrap: anywhere;
	}
	ol,
	ul {
		padding: 0;
		list-style: none;
	}
	ol {
		display: flex;
		justify-content: space-between;
		margin-top: 0.9rem;
		padding-top: 0.6rem;
		border-top: 3px solid var(--ink);
	}
	ol li {
		display: grid;
		justify-items: center;
		align-content: start;
		min-width: 3rem;
		font-weight: 600;
		font-size: 0.95rem;
	}
	ol :is(b, s) {
		font: italic 900 1.7rem / 1.2 'Girae Title', 'Girae Text', Arial, sans-serif;
	}
	s {
		opacity: 0.55;
	}
	.next b {
		color: var(--next);
		-webkit-text-stroke: 5px var(--ink);
		paint-order: stroke fill;
	}
	.buy {
		margin-top: auto;
		padding-top: 1rem;
	}
	.buy > b {
		display: inline-flex;
		align-items: center;
		min-height: 2.9rem;
	}
	.brief {
		display: none;
	}

	.designs {
		display: grid;
		grid-template-columns: 12rem minmax(0, 1fr);
		align-items: center;
		gap: 1.5rem;
		padding: 1.5rem var(--gut) 2.5rem;
	}
	.designs .title {
		font-size: 2.1rem;
	}
	ul {
		display: grid;
		grid-template-columns: repeat(5, minmax(0, 1fr));
		gap: 1rem;
	}
	ul :is(a, button) {
		display: block;
		width: 100%;
		text-align: left;
		text-decoration: none;
	}
	ul :is(b, span) {
		display: block;
		font-weight: 600;
		line-height: 1.3;
	}
	ul b {
		margin-top: 0.4rem;
		font-weight: 800;
	}
	ul :is(a, button):hover b {
		text-decoration: underline;
	}
	ul img,
	.picture {
		width: 100%;
		aspect-ratio: 3 / 2;
		border: 4px solid var(--ink);
		border-radius: 0.7rem;
		background: #fff;
		object-fit: cover;
	}
	.picture {
		margin-bottom: 1rem;
		overflow: hidden;
	}
	.picture img {
		width: 100%;
		height: 100%;
		object-fit: cover;
		transition: opacity 0.15s;
	}
	.waiting img {
		opacity: 0.35;
	}
	.help {
		display: grid;
		grid-template-columns: repeat(3, minmax(0, 1fr));
		gap: 2rem 2.5rem;
		padding: 1.8rem var(--gut) 3rem;
		border-top: 3px solid var(--fg);
	}
	.help .title {
		margin-bottom: 0.6rem;
		font-size: 1.6rem;
		line-height: 1.15;
	}
	.help p {
		line-height: 1.45;
	}
	dl {
		margin: 1rem 0 0;
		border-bottom: 3px solid var(--fg);
	}
	dl div {
		display: flex;
		flex-wrap: wrap;
		justify-content: space-between;
		gap: 0 1rem;
		padding: 0.45rem 0;
		border-top: 3px solid var(--fg);
		font-weight: 600;
	}
	dd {
		margin: 0;
		font-weight: 800;
	}
	dialog h2 {
		font-size: 1.5rem;
		line-height: 1.15;
	}
	dialog p {
		margin-top: 0.6rem;
	}

	@media (max-width: 820px) {
		.blocks {
			grid-template-columns: minmax(0, 1fr);
		}
		.blocks section {
			display: grid;
			grid-template-columns: minmax(0, 1fr) auto;
			align-items: center;
			gap: 0.1rem 0.6rem;
			padding: 1rem var(--gut) 1.1rem;
		}
		.mine .title {
			font-size: 2.2rem;
		}
		.mine strong {
			margin: 0;
			font-size: 4.6rem;
		}
		.about,
		.now,
		.chosen,
		ol {
			grid-column: 1 / -1;
		}
		.about {
			margin-top: 0.5rem;
		}
		.mine .btn {
			justify-self: start;
		}
		.upgrade .title {
			font-size: clamp(1.2rem, 6vw, 1.45rem);
		}
		.buy {
			grid-area: 1 / 2;
			margin: 0;
			padding: 0;
		}
		.upgrade .btn,
		.buy > b {
			min-height: 2.75rem;
			padding: 0 0.9rem;
			font-size: 1rem;
		}
		.buy > b {
			padding: 0;
		}
		.long {
			display: none;
		}
		.brief {
			display: inline;
		}
		.now {
			margin-top: 0.2rem;
		}
		.now b {
			font-size: 2.9rem;
		}
		ol {
			margin-top: 0.35rem;
		}
		ol li {
			font-size: 0.875rem;
		}
		ol :is(b, s) {
			font-size: 1.5rem;
		}
		.help {
			grid-template-columns: minmax(0, 1fr);
		}
		.designs {
			display: block;
			padding-right: 0;
		}
		ul {
			display: flex;
			margin-top: 0.8rem;
			padding-right: var(--gut);
			overflow-x: auto;
		}
		ul li {
			flex: none;
			width: 11rem;
		}
	}
</style>
