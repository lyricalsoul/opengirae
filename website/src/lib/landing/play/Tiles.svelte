<script lang="ts">
	import { page } from '$app/state';
	import type { Locale } from '@girae/i18n';
	import { HTML_LANG, localized, type SiteTexts } from '#lib/i18n.ts';
	import type { Item } from '#lib/server/player/shelf.ts';
	import Picture from './Picture.svelte';

	// `slots`: a missing card is a space with its name, instead of a faded picture
	let { items, slots = false }: { items: Item[]; slots?: boolean } = $props();
	const locale = $derived(page.data.locale as Locale);
	const t = $derived((page.data.site as SiteTexts).cards);
	const num = (n: number) => n.toLocaleString(HTML_LANG[locale]);
</script>

<ul>
	{#each items as item (item.key)}
		<li>
			<a href={localized(`/beta/card/${item.key}`, locale)}>
				{#if slots && !item.count}
					<span class={{ slot: true, square: item.square }}>{item.name}</span><span class="sr">{t.missing}</span>
				{:else}
					<span class={{ held: true, square: item.square, faded: !item.count }}>
						<Picture id={item.id} name={item.name} src={item.imageUrl} square={item.square} small />
						{#if item.count > 1}<em>{num(item.count)}×</em>{/if}
					</span>
					<b>{item.name}</b>
					{#if !slots && item.below}<small>{item.below}</small>{/if}
					{#if !item.count}<span class="sr">{t.missing}</span>{/if}
				{/if}
			</a>
		</li>
	{/each}
</ul>

<style>
	ul {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(8.4rem, 1fr));
		gap: 1.4rem 1.1rem;
		padding: 0;
		list-style: none;
	}
	a {
		display: block;
		text-decoration: none;
	}
	.held {
		position: relative;
		display: block;
		transition: translate 0.15s ease-out;
	}
	a:hover .held {
		translate: 0 -0.3rem;
	}
	.faded {
		opacity: 0.45;
	}
	em {
		position: absolute;
		top: -0.5rem;
		right: -0.4rem;
		padding: 0 0.4rem;
		border: 3px solid var(--ink);
		border-radius: 0.5rem;
		background: var(--yellow);
		color: var(--ink);
		font: 900 0.9375rem/1.5 'Girae Text', Arial, sans-serif;
	}
	b,
	small {
		display: block;
		line-height: 1.2;
		overflow-wrap: anywhere;
	}
	b {
		margin-top: 0.45rem;
		font-size: 1rem;
	}
	a:hover b {
		text-decoration: underline;
	}
	small {
		font-size: 0.9375rem;
	}
	.slot {
		display: grid;
		place-items: center;
		aspect-ratio: 450 / 630;
		padding: 0.5rem;
		border: 3px dashed currentColor;
		border-radius: 0.8rem;
		font-weight: 700;
		font-size: 1rem;
		line-height: 1.15;
		text-align: center;
		overflow-wrap: anywhere;
		hyphens: auto;
	}
	.slot:hover {
		border-style: solid;
	}
	.slot.square {
		aspect-ratio: 1;
	}
	@media (max-width: 820px) {
		ul {
			grid-template-columns: repeat(3, minmax(0, 1fr));
			gap: 1rem 0.8rem;
		}
		b {
			font-size: 0.9375rem;
		}
		small,
		.slot {
			font-size: 0.875rem;
		}
	}
	@media (prefers-reduced-motion: reduce) {
		.held {
			transition: none;
		}
	}
</style>
