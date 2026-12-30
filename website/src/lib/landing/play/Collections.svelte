<script lang="ts">
	import { page } from '$app/state';
	import { fill, plural, type Locale } from '@girae/i18n';
	import { HTML_LANG, localized, type SiteTexts } from '#lib/i18n.ts';
	import type { Collection } from '#lib/server/player/shelf.ts';
	import { hueOf } from './keys';
	import Picture from './Picture.svelte';

	let { collections }: { collections: Collection[] } = $props();
	const locale = $derived(page.data.locale as Locale);
	const t = $derived((page.data.site as SiteTexts).cards);
	const num = (n: number) => n.toLocaleString(HTML_LANG[locale]);
	const colors = ({ hue }: Collection) => {
		const [bg, on, small] = hueOf(hue);
		return `--cat:${bg};--on:${on};--small:${small}`;
	};
	const left = (c: Collection) => c.total - c.owned;
</script>

<ul>
	{#each collections as c (c.key)}
		<li style={colors(c)}>
			<a href={localized(`/beta/cards/${c.key}`, locale)}>
				<span class="title">{c.name}</span>
				<span class="far">
					<b>{fill(t.progress, { owned: num(c.owned), total: num(c.total) })}</b>
					{#if left(c) > 0}<span>{fill(plural(locale, t.left, left(c)), { count: num(left(c)) })}</span>{/if}
					{#if c.isGoal}<i>{t.goal}</i>{/if}
				</span>
				<span class="some" aria-hidden="true">
					{#each c.cards as card (card.id)}
						{#if card.owned}<Picture id={card.id} name={card.name} src={card.imageUrl} square={c.square} small />
						{:else}<span class={{ slot: true, square: c.square }}>{card.name}</span>{/if}
					{/each}
				</span>
			</a>
		</li>
	{/each}
</ul>

<style>
	ul {
		display: grid;
		grid-template-columns: repeat(3, minmax(0, 1fr));
		gap: 3px;
		padding: 3px 0;
		background: var(--ink);
		list-style: none;
	}
	li {
		background: var(--cat);
		color: var(--small);
		/* the frame and the outline around it are made for white pages */
		--sticker: none;
	}
	/* an incomplete last row would leave black boxes */
	li:last-child:nth-child(3n + 1) {
		grid-column: span 3;
	}
	li:last-child:nth-child(3n + 2) {
		grid-column: span 2;
	}
	a {
		display: block;
		height: 100%;
		min-height: 16.5rem;
		padding: 1.4rem 1.6rem 1.5rem;
		overflow: hidden;
		text-decoration: none;
	}
	li:nth-child(3n + 1) a {
		padding-left: var(--gut);
	}
	li:nth-child(3n) a {
		padding-right: min(var(--gut), 4rem);
	}
	a:focus-visible {
		outline-color: var(--on);
		outline-offset: -8px;
	}
	.title {
		display: block;
		color: var(--on);
		padding-right: 0.2em;
		overflow: hidden;
		white-space: nowrap;
		text-overflow: ellipsis;
		font-size: 1.95rem;
		line-height: 1.15;
	}
	a:hover .title {
		text-decoration: underline;
		text-decoration-thickness: 0.1em;
	}
	.far {
		display: flex;
		align-items: center;
		gap: 0.9rem;
		margin: 0.2rem 0 1rem;
		font-size: 1.0625rem;
	}
	i {
		padding: 0 0.5rem;
		background: #fff;
		color: var(--ink);
		font-style: normal;
		font-weight: 700;
	}
	.some {
		display: flex;
	}
	.some > :global(*) {
		flex: none;
		width: min(5.7rem, 21%);
		height: max-content;
		transition: translate 0.2s ease-out;
	}
	.some > :global(* + *) {
		margin-left: -0.45rem;
	}
	.some > :global(:nth-child(odd)) {
		rotate: -4deg;
	}
	.some > :global(:nth-child(even)) {
		rotate: 3deg;
	}
	a:hover .some > :global(*) {
		translate: 0 -0.35rem;
	}
	.slot {
		display: grid;
		place-items: center;
		aspect-ratio: 450 / 630;
		padding: 0.4rem;
		overflow: hidden;
		border: 3px dashed currentColor;
		border-radius: 0.7rem;
		font-weight: 700;
		font-size: 0.8125rem;
		line-height: 1.1;
		text-align: center;
		overflow-wrap: anywhere;
		hyphens: auto;
	}
	.some > .slot:not(:first-child) {
		margin-left: 0.3rem;
	}
	.slot.square {
		aspect-ratio: 1;
	}
	@media (max-width: 1100px) {
		ul {
			grid-template-columns: repeat(2, minmax(0, 1fr));
		}
		li:last-child:nth-child(n) {
			grid-column: auto;
		}
		li:last-child:nth-child(odd) {
			grid-column: span 2;
		}
		li:nth-child(n) a {
			padding-inline: 1.6rem;
		}
		li:nth-child(odd) a {
			padding-left: var(--gut);
		}
	}
	@media (max-width: 820px) {
		ul {
			grid-template-columns: minmax(0, 1fr);
		}
		li:last-child:nth-child(n) {
			grid-column: auto;
		}
		a,
		li:nth-child(n) a {
			min-height: 0;
			padding: 1rem var(--gut) 1.3rem;
		}
		.title {
			font-size: 1.75rem;
		}
		.far {
			margin-bottom: 0.8rem;
		}
	}
	@media (prefers-reduced-motion: reduce) {
		.some > :global(*) {
			transition: none;
		}
	}
</style>
