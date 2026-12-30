<script lang="ts">
	import { onMount, tick } from 'svelte';
	import hero from './art/hero.svg?url&no-inline';
	import arrowDesktop from './art/aim-d.svg?url';
	import arrowMobile from './art/aim-m.svg?url';
	import { fill } from '@girae/i18n';
	import type { SiteTexts } from '#lib/i18n.ts';
	import Card from './Card.svelte';
	import { drawCard, POOL, type PoolCard } from './cards';
	import { cardImage } from './images';

	let { text }: { text: SiteTexts['landing']['machine'] } = $props();

	type Dropped = { key: number; id: number; left: string; top: string; turn: number; layer: number; held: boolean };

	let current = $state(POOL[0]!);
	let pulls = $state(0);
	let copies = $state(1);
	let pulled = $state(false);
	let pile = $state<Dropped[]>([]);
	let pileBox: HTMLDivElement;
	let slot: HTMLDivElement;

	let next: PoolCard;
	let busy = false;
	let layer = 0;
	const drawn: Record<number, number> = {};

	// drawn ahead so the image is loaded by the time the lever goes down
	const drawNext = () => {
		next = drawCard();
		new Image().src = cardImage(next.id);
	};
	onMount(drawNext);

	const rand = (min: number, max: number) => min + Math.random() * (max - min);

	// percent across and distance from the bottom, so cards stay put when the page changes size
	const place = (x: number, y: number) => ({
		left: `${(x / pileBox.offsetWidth) * 100}%`,
		top: `calc(100% - ${pileBox.offsetHeight - y}px)`
	});

	async function toss(id: number) {
		const box = pileBox.getBoundingClientRect();
		const from = slot.getBoundingClientRect();
		pile.push({ key: pulls, id, left: `${from.left - box.left}px`, top: `${from.top - box.top}px`, turn: 0, layer: ++layer, held: false });
		const card = pile.at(-1)!;
		await tick();
		// reading the width also makes the browser draw the start position, so the fall animates
		const width = (pileBox.lastElementChild as HTMLElement).offsetWidth;
		Object.assign(card, place(rand(12, box.width - width - 12), box.height - width * rand(0.55, 0.95)), { turn: rand(-24, 24) });
		if (pile.length > (innerWidth > 820 ? 16 : 7)) pile.shift();
	}

	function pull() {
		if (busy) return;
		busy = pulled = true;
		setTimeout(() => {
			toss(current.id);
			current = next;
			copies = drawn[current.id] = (drawn[current.id] ?? 0) + 1;
			pulls++;
			pulled = busy = false;
			drawNext();
		}, 200);
	}

	function grab(e: PointerEvent, card: Dropped) {
		const el = e.currentTarget as HTMLElement;
		const x = e.clientX - el.offsetLeft;
		const y = e.clientY - el.offsetTop;
		card.held = true;
		card.layer = ++layer;
		el.setPointerCapture(e.pointerId);
		el.onpointermove = (m) => Object.assign(card, { left: `${m.clientX - x}px`, top: `${m.clientY - y}px` });
		el.onpointerup = el.onpointercancel = () => {
			el.onpointermove = el.onpointerup = el.onpointercancel = null;
			Object.assign(card, place(el.offsetLeft, el.offsetTop), { held: false });
		};
	}
</script>

<div class={["machine", { pulled }]}>
	<div class="ink">
		<svg viewBox="40 40 960 960" aria-hidden="true">
			{#each ['flag', 'london', 'cabinet', 'lever', 'noise'] as part (part)}
				<use href="{hero}#{part}" class={part === 'lever' ? 'lever' : undefined} />
			{/each}
		</svg>
	</div>
	<div class="arrow ink"><img src={arrowDesktop} alt="" /><img src={arrowMobile} alt="" /></div>
	<button class="pull" onclick={pull} aria-label={text.pull}></button>
	<div class="drop" bind:this={slot} aria-live="polite">
		{#key pulls}
			<Card id={current.id} name={fill(text.card, { name: current.name })} frame={0} class={pulls ? 'out' : ''} />
		{/key}
		<p>
			<b>{current.name}</b>
			{copies > 1 ? fill(text.copies, { count: copies }) : `${current.group}, ${text.rarities[current.rarity]}`}
		</p>
	</div>
</div>
<div class="pile" bind:this={pileBox} aria-hidden="true">
	{#each pile as card (card.key)}
		<Card
			id={card.id}
			class={card.held ? 'held' : ''}
			style="left:{card.left};top:{card.top};rotate:{card.turn}deg;z-index:{card.layer}"
			onpointerdown={(e) => grab(e, card)}
		/>
	{/each}
</div>
