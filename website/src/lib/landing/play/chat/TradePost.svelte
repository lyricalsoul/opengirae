<script lang="ts">
	import { page } from '$app/state';
	import type { ChatMessage } from '@girae/database/chat';
	import { fill, type Locale } from '@girae/i18n';
	import { localized, type SiteTexts } from '#lib/i18n.ts';
	import Picture from '../Picture.svelte';

	// `have`: how many this player has of what is wanted. `by`: who to trade with, null for their own
	let { offers, wants, have, by }: Pick<ChatMessage, 'offers' | 'wants'> & { have: Map<number, number>; by: number | null } = $props();
	const locale = $derived(page.data.locale as Locale);
	const t = $derived((page.data.site as SiteTexts).chat.post);
	const ids = (cards: ChatMessage['offers']) => cards.map((c) => c.id).join(',');
	const held = $derived(by === null ? [] : wants.filter((c) => have.has(c.id)));
	const names = $derived(new Intl.ListFormat(locale).format(held.map((c) => `${c.name} ${have.get(c.id)}x`)));
</script>

{#snippet side(title: string, cards: ChatMessage['offers'])}
	<div>
		<b>{title}</b>
		<ul>{#each cards as c (c.id)}<li><a href={localized(`/beta/card/${c.id}`, locale)} title={c.name} aria-label={c.name}><Picture id={c.id} name={c.name} src={c.imageUrl} small /></a></li>{/each}</ul>
	</div>
{/snippet}

<div class="post">
	{#if offers.length}{@render side(t.offers, offers)}{/if}
	{#if offers.length && wants.length}<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8.5h15M15 4.5l4 4-4 4M20 16H5M9 12l-4 4 4 4" /></svg>{/if}
	{#if wants.length}{@render side(t.wants, wants)}{/if}
	{#if by !== null}
		<div class="answer">
			{#if held.length}<b>{fill(t.have, { names })}</b>{/if}
			<a class="btn" href={localized(`/beta/mercado?jogador=${by}&quer=${ids(offers)}&dou=${ids(held)}`, locale)}>{t.propose}</a>
		</div>
	{/if}
</div>

<style>
	.post {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.8rem 1.1rem;
		width: fit-content;
		max-width: 100%;
		margin-top: 0.4rem;
		padding: 0.8rem 1rem;
		border-radius: 0.8rem;
		background: var(--fg);
		color: var(--bg);
	}
	b {
		font-weight: 900;
		overflow-wrap: anywhere;
	}
	ul {
		display: flex;
		gap: 0.4rem;
		margin: 0.3rem 0 0;
		padding: 0;
		list-style: none;
	}
	li {
		width: 4.9rem;
	}
	li a {
		display: block;
		color: inherit;
		font-size: 0.75rem;
	}
	svg {
		flex: none;
		width: 2rem;
		fill: none;
		stroke: currentColor;
		stroke-width: 3;
	}
	.answer {
		display: grid;
		flex: 0 1 auto;
		justify-items: start;
		gap: 0.6rem;
		max-width: 17rem;
	}
	.btn {
		min-height: 2.75rem;
		padding: 0 1.1rem;
		border-width: 3px;
		font-size: 1.0625rem;
	}
	@media (max-width: 820px) {
		.post {
			gap: 0.6rem 0.7rem;
			padding: 0.7rem;
		}
		li {
			width: 3.7rem;
		}
		svg {
			width: 1.4rem;
		}
	}
</style>
