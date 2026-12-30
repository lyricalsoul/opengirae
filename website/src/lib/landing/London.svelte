<script lang="ts">
	import { onMount, untrack } from 'svelte';
	import type { SiteTexts } from '#lib/i18n.ts';
	import { FACES } from './cards';
	import { cardImage } from './images';

	let { text }: { text: SiteTexts['landing']['bus'] } = $props();
	let root: HTMLDivElement;
	let art = $state('');
	let parked = $state(false);
	let visible = $state(false);
	let still = $state(false);
	let trip = $state.raw<Animation>();

	const find = (selector: string) => root.querySelector<SVGElement>(selector)!;

	function board() {
		const riders = Object.entries(FACES).sort(() => Math.random() - 0.5);
		root.querySelectorAll('.seat').forEach((seat, i) => {
			const [id, [x, y, zoom]] = riders[i]!;
			const width = 56 * zoom;
			const height = width * 1.4;
			// centers the face in the window without leaving an empty edge
			const at = (face: number, size: number, half: number) => Math.min(-half, Math.max(half - size, -face * size));
			const attrs = { href: cardImage(id), width, height, x: at(x, width, 26), y: at(y, height, 28) };
			for (const [name, value] of Object.entries(attrs)) seat.setAttribute(name, String(value));
		});
	}

	function drive() {
		board();
		trip = find('#bus').animate(
			[
				{ transform: 'translate(-540px,-151px)', easing: 'cubic-bezier(.2,.7,.3,1)' },
				{ transform: 'none', offset: 0.32 },
				{ transform: 'none', offset: 0.68, easing: 'cubic-bezier(.7,0,.9,.6)' },
				{ transform: 'translate(240px,67px)' }
			],
			{ duration: 7500, fill: 'both' }
		);
		trip.onfinish = () => {
			trip?.cancel();
			drive();
		};
	}

	function setClock() {
		const now = new Date();
		find('#mm').style.transform = `rotate(${now.getMinutes() * 6}deg)`;
		find('#hh').style.transform = `rotate(${now.getHours() * 30 + now.getMinutes() / 2}deg)`;
	}

	$effect(() => {
		if (!art) return;
		setClock();
		untrack(() => (still ? board() : drive()));
		const clock = setInterval(setClock, 20_000);
		return () => clearInterval(clock);
	});

	$effect(() => {
		if (visible && !parked) trip?.play();
		else trip?.pause();
	});

	onMount(() => {
		still = matchMedia('(prefers-reduced-motion:reduce)').matches;
		// the drawing only downloads when the visitor gets close to it
		const near = new IntersectionObserver(
			async ([entry]) => {
				if (!entry!.isIntersecting) return;
				near.disconnect();
				art = (await import('./art/london.svg?raw')).default;
			},
			{ rootMargin: '1200px' }
		);
		near.observe(root);
		const seen = new IntersectionObserver(([entry]) => (visible = entry!.isIntersecting), { threshold: 0.3 });
		seen.observe(root);
		return () => {
			near.disconnect();
			seen.disconnect();
		};
	});
</script>

<div class={["london ink", { awake: visible && !parked }]} bind:this={root}>
	{@html art}
	<button
		onclick={() => (still ? board() : (parked = !parked))}
		aria-label={still ? text.shuffle : parked ? text.start : text.stop}
	></button>
</div>
