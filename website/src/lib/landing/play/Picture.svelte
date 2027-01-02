<script lang="ts">
	import { page } from '$app/state';
	import type { SiteTexts } from '#lib/i18n.ts';
	import Card from '../Card.svelte';
	import { thumbOf } from './keys';

	// a card's picture, or its name where it has none or it didn't load
	let { id, name, src, square = false, label = false, small = false, rarity, live = false }: { id: number; name: string; src: string | null; square?: boolean; label?: boolean; small?: boolean; rarity?: string; live?: boolean } = $props();
	// the original stays the one compared, so an error is about this picture
	const shown = $derived(src && small ? thumbOf(src) : (src ?? ''));
	// `live`: the burst is always there and moves, for a card shown on its own
	let broken = $state<string>();
	const MEDALS: Record<string, string> = { Lendário: 'gold', Raro: 'silver', Comum: 'bronze' };
	const medal = $derived(rarity && MEDALS[rarity]);
	const said = $derived(rarity && ((page.data.site as SiteTexts).landing.machine.rarities as Record<string, string>)[rarity]);
</script>

{#snippet won()}{#if medal}<i class={["burst", medal, { live }]}></i><span class="medal {medal}" role="img" aria-label={said}></span>{/if}{/snippet}

{#if src && src !== broken}
	<!-- `label`: false where the name is already written beside it -->
	<Card {id} class={medal ? 'pops' : ''} src={shown} lazy={small} name={label ? name : ''} style={square ? 'aspect-ratio: 1' : ''} onerrorcapture={() => (broken = src)} children={won} />
{:else}
	<div class={{ card: true, unseen: true, square, pops: medal }}><span class="none">{name}</span>{@render won()}</div>
{/if}

<style>
	.unseen {
		container-type: inline-size;
	}
	.none {
		position: absolute;
		inset: 0;
		display: grid;
		place-items: center;
		overflow: hidden;
		padding: 6%;
		border: 4px solid var(--ink);
		border-radius: 0.8rem;
		background: #fff;
		color: var(--ink);
		font-weight: 800;
		/* as big as the card lets it be */
		font-size: clamp(0.7rem, 13cqi, 1.6rem);
		line-height: 1.1;
		text-align: center;
		overflow-wrap: anywhere;
		hyphens: auto;
	}
	.square {
		aspect-ratio: 1;
	}
	.gold {
		--medal: url('../art/medal1.svg');
		--burst: url('../art/burst1.svg');
	}
	.silver {
		--medal: url('../art/medal2.svg');
		--burst: url('../art/burst2.svg');
	}
	.bronze {
		--medal: url('../art/medal3.svg');
		--burst: url('../art/burst3.svg');
	}
	/* on the left: how many copies there are goes on the right, and the next card of a pile covers it */
	.medal {
		position: absolute;
		z-index: 1;
		top: -0.6rem;
		left: -0.5rem;
		width: clamp(1.5rem, 27%, 4.5rem);
		aspect-ratio: 84 / 110;
		background: var(--medal) center / contain no-repeat;
		pointer-events: none;
	}
	.burst {
		position: absolute;
		z-index: -1;
		inset: -17% -27% -1%;
		background: var(--burst) center / 100% 100% no-repeat;
		opacity: 0;
		transform: scale(0.4) rotate(-25deg);
		pointer-events: none;
	}
	.live {
		inset: -17% -27% -14%;
		opacity: 1;
		transform: none;
		animation:
			burst 0.45s cubic-bezier(0.2, 1.6, 0.4, 1),
			/* few frames, like a drawing that moves */
			wobble 1.2s 0.45s steps(1) infinite;
	}
	@keyframes burst {
		from {
			opacity: 0;
			transform: scale(0.4) rotate(-25deg);
		}
	}
	@keyframes wobble {
		25% {
			transform: rotate(3deg) scale(1.03);
		}
		50% {
			transform: rotate(-2deg) scale(0.98);
		}
		75% {
			transform: rotate(1.5deg) scale(1.05);
		}
	}
	:global(.card.pops) {
		isolation: isolate;
	}
	:global(.card.pops),
	.medal,
	.burst {
		transition: transform 0.28s cubic-bezier(0.2, 1.6, 0.4, 1);
	}
	@media (hover: hover) {
		:global(:is(a, button):is(:hover, :focus-visible) .card.pops) {
			z-index: 2;
			transform: translateY(-3%) rotate(-3deg) scale(1.08);
		}
		:global(:is(a, button):is(:hover, :focus-visible)) .burst {
			opacity: 1;
			transform: none;
		}
		:global(:is(a, button):is(:hover, :focus-visible)) .medal {
			transform: rotate(-12deg) scale(1.2);
		}
	}
	/* a finger has no hover, so it's while it's down */
	@media (hover: none) {
		:global(:is(a, button):active .card.pops) {
			z-index: 2;
			transform: translateY(-3%) rotate(-3deg) scale(1.08);
		}
		:global(:is(a, button):active) .burst {
			opacity: 1;
			transform: none;
		}
	}
	@media (prefers-reduced-motion: reduce) {
		.medal,
		.burst {
			transition: none;
			animation: none;
		}
	}
</style>
