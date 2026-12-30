<script lang="ts">
	import { onMount, type Snippet } from 'svelte';
	import video from './art/ze.mp4?url';
	import type { SiteTexts } from '#lib/i18n.ts';
	import Card from './Card.svelte';

	const ZE = 13723;
	// across %, down %, turn. the last card is the one the others merge into
	const START = [[-31, -31, -8], [31, -29, 6], [-30, 31, 5], [32, 30, -7], [0, 0, -2]];

	let { text, children }: { text: SiteTexts['landing']['captivity']; children: Snippet } = $props();
	let section: HTMLElement;
	let player = $state<HTMLVideoElement>();
	let progress = $state(0);
	let paused = $state(true);
	const done = $derived(progress === 1);

	const scrub = () => {
		const box = section.getBoundingClientRect();
		const t = Math.min(1, Math.max(0, (-box.top / (box.height - innerHeight) - 0.08) / 0.55));
		progress = t * t * (3 - 2 * t);
	};
	onMount(scrub);

	const play = () => player?.play().catch(() => {});
	$effect(() => {
		if (!done) player?.pause();
		else if (!matchMedia('(prefers-reduced-motion:reduce)').matches) play();
	});
</script>

<svelte:window onscroll={scrub} onresize={scrub} />

<section class="cat" bind:this={section}>
	<div>
		<div>{@render children()}</div>
		<div class={["stage", { done }]} style="--p:{progress}">
			{#each START as [x, y, turn], i (i)}
				<Card id={ZE} name={i ? '' : 'Zé Gotinha'} frame={i % 3} class="one" style="--x:{x}%;--y:{y}%;--r:{turn}deg">
					{#if i === START.length - 1}
						<video bind:this={player} bind:paused src={video} muted loop playsinline preload="none"></video>
					{/if}
				</Card>
			{/each}
			{#if done}
				<button onclick={() => (paused ? play() : player?.pause())} aria-label={paused ? text.play : text.pause}></button>
			{/if}
		</div>
	</div>
</section>
