<script lang="ts">
	import type { Snippet } from 'svelte';
	import type { HTMLAttributes } from 'svelte/elements';
	import frame0 from './art/frame0.svg?url';
	import frame1 from './art/frame1.svg?url';
	import frame2 from './art/frame2.svg?url';
	import { cardImage } from './images';

	const frames = [frame0, frame1, frame2];

	let {
		id,
		name = '',
		// a card of the game, by its address. without it, one of the site's own pictures
		src = cardImage(id),
		frame = id % 3,
		class: extra = '',
		// for lists: loads when it's about to show
		lazy = false,
		children,
		...rest
	}: { id: number; name?: string; src?: string; frame?: number; lazy?: boolean; children?: Snippet } & Omit<HTMLAttributes<HTMLDivElement>, 'id' | 'src'> = $props();
</script>

<div class="card f{frame} {extra}" {...rest}>
	<!-- a few cards are videos -->
	{#if src.endsWith('.mp4')}
		<video {src} autoplay muted loop playsinline aria-label={name || undefined}></video>
	{:else}
		<img class="photo" draggable="false" loading={lazy ? 'lazy' : undefined} {src} alt={name} />
	{/if}
	{@render children?.()}
	<img class="frame" draggable="false" src={frames[frame]} alt="" />
</div>
