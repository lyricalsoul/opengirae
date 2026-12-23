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
		frame = id % 3,
		class: extra = '',
		children,
		...rest
	}: { id: number; name?: string; frame?: number; children?: Snippet } & Omit<HTMLAttributes<HTMLDivElement>, 'id'> = $props();
</script>

<div class="card f{frame} {extra}" {...rest}>
	<img class="photo" draggable="false" src={cardImage(id)} alt={name} />
	{@render children?.()}
	<img class="frame" draggable="false" src={frames[frame]} alt="" />
</div>
