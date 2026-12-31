<script lang="ts">
	import { page } from '$app/state';
	import { MAX_PAGE_STICKERS, STICKER_PLACE, STICKER_SIZE, type PageFont, type PagePart } from '@girae/database/pageStyle';
	import { fill, plural, type Locale } from '@girae/i18n';
	import { bgImage } from '#lib/css.ts';
	import { HTML_LANG, type SiteTexts } from '#lib/i18n.ts';
	import type { PageLook, PageSticker } from '#lib/server/player/profile.ts';
	import { inkOn, type Favorite } from './keys';
	import { FONTS, nameSize } from './fonts';
	import Picture from './Picture.svelte';

	// the top of a player's page. with `onstickers`, the stickers can be moved
	let { name, handle, face, bio, look, card, numbers, onstickers }: {
		name: string; handle?: string | null; face?: string | null; bio: string; look: Omit<PageLook, 'font'> & { font: PageFont }; card: Favorite | null;
		numbers: { count: number; completed: number; prestige: number | null; reputation: number };
		onstickers?: (stickers: PageSticker[]) => void;
	} = $props();
	const locale = $derived(page.data.locale as Locale);
	const t = $derived((page.data.site as SiteTexts).profile);
	const num = (n: number) => n.toLocaleString(HTML_LANG[locale]);
	const counts = $derived<[number, string][]>([
		[numbers.count, plural(locale, t.counts.cards, numbers.count)],
		[numbers.completed, plural(locale, t.counts.completed, numbers.completed)],
		numbers.prestige === null ? [numbers.reputation, t.counts.reputation] : [numbers.prestige, t.counts.prestige],
	]);
	const stickers = $derived(look.stickers.filter((s) => s.id !== 'card' || card));
	let brokenFace = $state<string | null>();

	const parts = $state<Record<PagePart, HTMLElement | undefined>>({ panel: undefined, wall: undefined });
	let chosen = $state<PageSticker['id']>();
	const clamp = (n: number, { min, max }: { min: number; max: number }) => Math.min(max, Math.max(min, n));
	const round = (n: number) => Math.round(n * 100) / 100;
	const change = (id: PageSticker['id'], to: Partial<PageSticker>) => onstickers?.(look.stickers.map((s) => (s.id === id ? { ...s, ...to } : s)));
	const takeOff = (id: PageSticker['id']) => onstickers?.(look.stickers.filter((s) => s.id !== id));

	// from a point on the screen to a place in one of the two parts. the size stays the same on the screen
	function placeAt(x: number, y: number, width: number) {
		const wall = parts.wall!.getBoundingClientRect();
		const on: PagePart = x >= wall.left && x <= wall.right && y >= wall.top && y <= wall.bottom ? 'wall' : 'panel';
		const box = parts[on]!.getBoundingClientRect();
		return {
			on, size: round(clamp((width / box.width) * 100, STICKER_SIZE)),
			x: round(clamp(((x - box.left) / box.width) * 100, STICKER_PLACE)), y: round(clamp(((y - box.top) / box.height) * 100, STICKER_PLACE)),
		};
	}

	let work: ((e: PointerEvent) => void) | undefined;
	function middleOf({ on, x, y, size }: PageSticker) {
		const box = parts[on]!.getBoundingClientRect();
		return { x: box.left + (x / 100) * box.width, y: box.top + (y / 100) * box.height, width: (size / 100) * box.width };
	}
	function move(e: PointerEvent, s: PageSticker) {
		if (!onstickers || e.button) return;
		chosen = s.id;
		const from = middleOf(s);
		const [dx, dy] = [from.x - e.clientX, from.y - e.clientY];
		// a tap on it isn't a change
		let moved = false;
		work = (m) => {
			moved ||= Math.hypot(m.clientX - e.clientX, m.clientY - e.clientY) > 4;
			if (moved) change(s.id, placeAt(m.clientX + dx, m.clientY + dy, from.width));
		};
	}
	function resize(e: PointerEvent, s: PageSticker) {
		if (e.button) return;
		e.stopPropagation();
		const { x, y } = middleOf(s);
		const [far, angle] = [Math.hypot(e.clientX - x, e.clientY - y), Math.atan2(e.clientY - y, e.clientX - x)];
		work = (m) => {
			let turn = s.turn + ((Math.atan2(m.clientY - y, m.clientX - x) - angle) * 180) / Math.PI;
			turn = ((turn + 540) % 360) - 180;
			change(s.id, { size: round(clamp((s.size * Math.hypot(m.clientX - x, m.clientY - y)) / far, STICKER_SIZE)), turn: Math.abs(turn) < 4 ? 0 : round(turn) });
		};
	}
	function keys(e: KeyboardEvent, s: PageSticker) {
		if (!onstickers) return;
		const step = { ArrowLeft: [-2, 0], ArrowRight: [2, 0], ArrowUp: [0, -2], ArrowDown: [0, 2] }[e.key];
		if (step) {
			const at = middleOf(s);
			const unit = at.width / s.size;
			change(s.id, placeAt(at.x + step[0]! * unit, at.y + step[1]! * unit, at.width));
		} else if (e.key === '+' || e.key === '=' || e.key === '-') change(s.id, { size: clamp(s.size + (e.key === '-' ? -2 : 2), STICKER_SIZE) });
		else if (e.key === '[' || e.key === ']') change(s.id, { turn: clamp(s.turn + (e.key === '[' ? -5 : 5), { min: -180, max: 180 }) });
		else if (e.key === 'Delete' || e.key === 'Backspace') takeOff(s.id);
		else return;
		e.preventDefault();
	}

	// puts a new one on the page, each a little apart from the last. `false` when there is no room for more
	export function add(id: PageSticker['id'], url: string | null) {
		const n = look.stickers.length;
		if (n >= MAX_PAGE_STICKERS) return false;
		onstickers?.([...look.stickers, { id, url, on: 'wall', x: 30 + ((n * 23) % 50), y: 30 + ((n * 31) % 45), size: id === 'card' ? 38 : 30, turn: 0 }]);
		chosen = id;
		return true;
	}
	// the same, held by the pointer that took it from the list
	export function carry(e: PointerEvent, id: PageSticker['id'], url: string | null) {
		if (!look.stickers.some((s) => s.id === id) && !add(id, url)) return false;
		chosen = id;
		const width = middleOf(look.stickers.find((s) => s.id === id)!).width;
		work = (m) => change(id, placeAt(m.clientX, m.clientY, width));
		work(e);
		return true;
	}
</script>

<svelte:window onpointermove={(e) => work?.(e)} onpointerup={() => (work = undefined)} onpointercancel={() => (work = undefined)}
	onpointerdown={(e) => { if (chosen !== undefined && !(e.target as Element).closest?.('.sticker')) chosen = undefined; }} />

{#snippet picture(s: PageSticker)}
	{#if s.id === 'card'}{#if card}<Picture id={card.id} name={card.name} src={card.imageUrl} label={!onstickers} />{/if}
	{:else}<img src={s.url} alt="" draggable="false" />{/if}
{/snippet}

{#snippet placed(on: PagePart)}
	{#each stickers.filter((s) => s.on === on) as s (s.id)}
		<div class={{ sticker: true, chosen: onstickers && s.id === chosen }} style="left: {s.x}%; top: {s.y}%; width: {s.size}%; rotate: {s.turn}deg">
			{#if onstickers}
				<button class="hold" onpointerdown={(e) => move(e, s)} onkeydown={(e) => keys(e, s)} onfocus={() => (chosen = s.id)}
					aria-label={s.id === 'card' ? t.favorite.card : fill(t.editor.sticker, { n: look.stickers.indexOf(s) + 1 })} aria-describedby="sticker-keys">{@render picture(s)}</button>
				{#if s.id === chosen}
					<button class="off" onclick={() => takeOff(s.id)} aria-label={t.editor.takeOff}><svg viewBox="0 0 12 12"><path d="M3 3l6 6M9 3l-6 6" /></svg></button>
					<span class="size" onpointerdown={(e) => resize(e, s)} role="presentation"><svg viewBox="0 0 12 12"><path d="M3 3l6 6M3 6V3h3M9 6v3H6" /></svg></span>
				{/if}
			{:else}{@render picture(s)}{/if}
		</div>
	{/each}
{/snippet}

<div class={{ outside: true, blurred: look.background && !onstickers }} style="background: {look.color}; {look.background ? bgImage(look.background.url).replace('background-image', '--wall') : ''}">
<div class={{ top: true, edited: onstickers, wallpaper: look.background }} style="--color: {look.color}; --on: {inkOn(look.color)};">
	{#if onstickers}<p class="sr" id="sticker-keys">{t.editor.keys}</p>{/if}
	<div class="parts">
		<div class="panel" bind:this={parts.panel}>
			<div class="words">
				<span class="face" aria-hidden="true">{#if face && face !== brokenFace}<img src={face} alt="" draggable="false" onerror={() => (brokenFace = face)} />{:else}{[...name.trim()][0]?.toUpperCase()}{/if}</span>
				<svelte:element this={onstickers ? 'p' : 'h1'} class="name" style="font: {FONTS[look.font].css}; font-size: calc(var(--name) * 1cqi); --name: {nameSize(name, look.font, 33, 88)}; --alone: {nameSize(name, look.font, 42, 184)}; line-height: 1">{name}</svelte:element>
				{#if handle}<p class="at">@{handle}</p>{/if}
				{#if bio}<p class="bio">{bio}</p>{/if}
				<dl>{#each counts as [n, what] (what)}<div><dt>{what}</dt><dd>{num(n)}</dd></div>{/each}</dl>
			</div>
			{@render placed('panel')}
		</div>
		<div class={{ open: true, bare: !onstickers && !look.background && !stickers.some((s) => s.on === 'wall') }} bind:this={parts.wall}>{@render placed('wall')}</div>
	</div>
</div>
</div>

<style>
	.outside {
		position: relative;
		overflow: hidden;
	}
	/* only seen on screens wider than the top gets */
	@media (min-width: 87rem) {
		.blurred::before {
			content: '';
			position: absolute;
			inset: -3rem;
			background: var(--wall) center / cover;
			filter: blur(1.5rem);
		}
	}
	.top {
		/* 4% of the most it can be wide is where the rest of the page starts, on any screen */
		--side: 4%;
		max-width: 87rem;
		margin-inline: auto;
		/* a share of the width, so the picture is cut the same way on every screen */
		--over: 3cqi;
		container-type: inline-size;
		position: relative;
		overflow: hidden;
		background: var(--wall, none) var(--color) center / cover;
		color: var(--on);
	}
	.edited {
		user-select: none;
	}
	.parts {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		padding: var(--over) var(--side);
	}
	.panel {
		position: relative;
		z-index: 1;
		width: 96%;
	}
	.open {
		position: relative;
		z-index: 1;
		margin-block: calc(-1 * var(--over));
		pointer-events: none;
	}
	/* everything inside follows its width, so a sticker beside the name stays there on any screen */
	.words {
		container-type: inline-size;
		display: flex;
		flex-direction: column;
		justify-content: center;
		aspect-ratio: 1.17;
		border: 3px solid transparent;
		border-radius: 0.8rem;
	}
	.wallpaper .words {
		border-color: var(--ink);
		background: var(--color);
	}
	/* with nothing on the other half, the words may use it */
	@media (min-width: 701px) {
		.top:not(.wallpaper) .name {
			--name: var(--alone) !important;
			width: 190cqi;
		}
		.top:not(.wallpaper) .bio {
			width: 130cqi;
			font-size: 5cqi;
		}
	}
	.words > * {
		margin-inline: 6cqi;
	}
	/* no box around them, so they line up with the rest of the page */
	.top:not(.wallpaper) .words > * {
		margin-inline: 0;
	}
	.words > :first-child {
		margin-top: 5cqi;
	}
	.face {
		display: grid;
		place-items: center;
		flex: none;
		width: 19cqi;
		height: 19cqi;
		overflow: hidden;
		border: max(2px, 0.7cqi) solid var(--ink);
		border-radius: 50%;
		background: var(--yellow);
		color: var(--ink);
		font-weight: 900;
		font-size: 9cqi;
		line-height: 1;
	}
	.face img {
		height: 100%;
		object-fit: cover;
	}
	.name {
		max-width: none;
		margin-top: 2cqi;
		letter-spacing: -0.01em;
		overflow-wrap: anywhere;
	}
	.at {
		max-width: none;
		margin-top: 0.4cqi;
		font-weight: 700;
		font-size: max(1.0625rem, 1.5cqi);
		opacity: 0.8;
	}
	.bio {
		max-width: none;
		margin-top: 2cqi;
		font-size: 4cqi;
		line-height: 1.3;
		overflow-wrap: anywhere;
	}
	dl {
		display: flex;
		gap: 5cqi;
		margin-block: 3.5cqi 5cqi;
	}
	dl div {
		display: flex;
		flex-direction: column-reverse;
	}
	dt {
		margin-top: 0.8cqi;
		font-weight: 600;
		font-size: 3.1cqi;
		line-height: 1.2;
	}
	dd {
		margin: 0;
		font: italic 900 5.8cqi / 1 'Girae Title', 'Girae Text', Arial, sans-serif;
	}
	.sticker {
		position: absolute;
		translate: -50% -50%;
		pointer-events: none;
	}
	.sticker img {
		display: block;
		width: 100%;
	}
	.edited .sticker,
	.edited .sticker > * {
		pointer-events: auto;
	}
	.hold {
		display: block;
		width: 100%;
		cursor: grab;
		touch-action: none;
	}
	.hold:active {
		cursor: grabbing;
	}
	.hold > :global(*) {
		pointer-events: none;
	}
	.chosen {
		z-index: 2;
		outline: 3px solid var(--ink);
		outline-offset: 2px;
	}
	.hold:focus-visible {
		outline: 0;
	}
	.off,
	.size {
		position: absolute;
		right: -0.9rem;
		display: grid;
		place-items: center;
		width: 1.8rem;
		height: 1.8rem;
		border: 3px solid var(--ink);
		border-radius: 50%;
		background: #fff;
		color: var(--ink);
		touch-action: none;
	}
	.off {
		top: -0.9rem;
		background: var(--magenta);
	}
	.size {
		bottom: -0.9rem;
		cursor: nwse-resize;
	}
	/* a bigger place to touch */
	.off::after,
	.size::after {
		content: '';
		position: absolute;
		inset: -0.6rem;
	}
	.off svg,
	.size svg {
		width: 0.9rem;
		fill: none;
		stroke: currentColor;
		stroke-width: 2;
		stroke-linecap: round;
	}
	@media (max-width: 700px) {
		.top {
			--side: calc(var(--gut) * 0.6);
			background-image: none;
		}
		.top:not(.wallpaper) {
			--side: var(--gut);
		}
		.edited.top {
			--side: 3cqi;
		}
		.parts {
			grid-template-columns: minmax(0, 1fr);
			padding-block: 0;
		}
		.panel {
			width: 100%;
		}
		/* stickers may hang over the other half and over what comes after, but not over the bar above */
		.outside,
		.top {
			overflow: clip visible;
		}
		.outside {
			z-index: 1;
			clip-path: inset(0 0 -100vh);
		}
		/* one order for both halves: the pictures, the words, the stickers */
		.top {
			isolation: isolate;
		}
		.panel,
		.open {
			z-index: auto;
		}
		.words {
			position: relative;
			z-index: 1;
		}
		.sticker {
			z-index: 2;
		}
		.sticker.chosen {
			z-index: 3;
		}
		.wallpaper .panel::before {
			content: '';
			position: absolute;
			inset: 0 calc(-1 * var(--side));
			border-top: 4px solid var(--ink);
			background: var(--color);
		}
		.wallpaper .words {
			border-color: transparent;
			background: none;
		}
		.words {
			aspect-ratio: auto;
			padding-block: 1cqi 3cqi;
		}
		/* the half of the picture that is beside the name on a computer, with its stickers in the same places */
		.open {
			order: -1;
			margin: 0 calc(-1 * var(--side));
			aspect-ratio: 1.05;
		}
		.wallpaper .open::before {
			content: '';
			position: absolute;
			inset: 0 -8.7% 0 auto;
			width: 217.4%;
			background: var(--wall) center / cover;
		}
		.bare {
			aspect-ratio: auto;
			height: 0.6rem;
		}
	}
</style>
