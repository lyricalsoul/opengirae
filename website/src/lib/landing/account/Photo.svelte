<script lang="ts" module>
	import { PHOTO } from '@girae/database/constants';

	// how much of the frame is the circle. the photo starts by covering the whole frame
	const CIRCLE = 0.92;
	const TYPES = ['image/jpeg', 'image/png', 'image/webp'];
	export type Picked = { src: string; width: number; height: number };

	export async function open(file: File): Promise<Picked | 'photo_type' | 'photo_big' | 'photo_small'> {
		if (!TYPES.includes(file.type)) return 'photo_type';
		if (file.size > PHOTO.maxMb * 1024 * 1024) return 'photo_big';
		const image = new Image();
		image.src = URL.createObjectURL(file);
		const isOpen = await image.decode().then(() => true, () => false);
		const { src, naturalWidth: width, naturalHeight: height } = image;
		if (isOpen && Math.min(width, height) >= PHOTO.minSide) return { src, width, height };
		URL.revokeObjectURL(src);
		return isOpen ? 'photo_small' : 'photo_type';
	}
</script>

<script lang="ts">
	// the photo with the circle that will be kept. moving is counted in circles, so the size on the screen doesn't matter
	let { photo, zoom, label }: { photo: Picked; zoom: number; label: string } = $props();

	let image = $state<HTMLImageElement>();
	let circle = $state<HTMLElement>();
	let at = $state({ x: 0, y: 0 });
	let from: { x: number; y: number } | undefined;

	const short = $derived(Math.min(photo.width, photo.height));
	// the part of the photo inside the circle, in its own pixels
	const side = $derived((short * CIRCLE) / zoom);
	const size = $derived({ x: photo.width / side, y: photo.height / side });
	// it never leaves a part of the circle empty, also after zooming out
	const keep = (n: number, length: number) => Math.min((length - 1) / 2, Math.max((1 - length) / 2, n));
	const place = $derived({ x: keep(at.x, size.x), y: keep(at.y, size.y) });
	const move = (x: number, y: number) => (at = { x: keep(place.x + x, size.x), y: keep(place.y + y, size.y) });

	function drag(e: PointerEvent) {
		if (!from) return;
		const { width } = circle!.getBoundingClientRect();
		move((e.clientX - from.x) / width, (e.clientY - from.y) / width);
		from = { x: e.clientX, y: e.clientY };
	}
	const KEYS: Record<string, [number, number]> = { ArrowLeft: [-0.04, 0], ArrowRight: [0.04, 0], ArrowUp: [0, -0.04], ArrowDown: [0, 0.04] };
	function press(e: KeyboardEvent) {
		const by = KEYS[e.key];
		if (!by) return;
		e.preventDefault();
		move(...by);
	}

	// only this part is sent: the rest of the photo, and where it was taken, stay on their device
	export function cut(): Promise<Blob | null> {
		const canvas = document.createElement('canvas');
		canvas.width = canvas.height = PHOTO.side;
		const context = canvas.getContext('2d')!;
		context.fillStyle = '#fff';
		context.fillRect(0, 0, PHOTO.side, PHOTO.side);
		context.drawImage(image!, photo.width / 2 - (place.x + 0.5) * side, photo.height / 2 - (place.y + 0.5) * side, side, side, 0, 0, PHOTO.side, PHOTO.side);
		return new Promise((done) => canvas.toBlob(done, 'image/jpeg', 0.92));
	}
</script>

<!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
<div
	role="group"
	aria-label={label}
	tabindex="0"
	onkeydown={press}
	onpointerdown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); from = { x: e.clientX, y: e.clientY }; }}
	onpointermove={drag}
	onpointerup={() => (from = undefined)}
	onpointercancel={() => (from = undefined)}
>
	<span bind:this={circle} style:inset="{(1 - CIRCLE) * 50}%">
		<img bind:this={image} src={photo.src} alt="" draggable="false" style:width="{size.x * 100}%" style:left="{50 + place.x * 100}%" style:top="{50 + place.y * 100}%" />
	</span>
</div>

<style>
	div {
		position: relative;
		width: 100%;
		aspect-ratio: 1;
		overflow: hidden;
		border: 4px solid var(--ink);
		border-radius: 0.75rem;
		background: var(--ink);
		touch-action: none;
		cursor: grab;
	}
	div:active {
		cursor: grabbing;
	}
	span {
		position: absolute;
	}
	img {
		position: absolute;
		max-width: none;
		height: auto;
		translate: -50% -50%;
		user-select: none;
	}
	span::after {
		content: '';
		position: absolute;
		inset: 0;
		border-radius: 50%;
		box-shadow:
			0 0 0 4px #fff,
			0 0 0 100rem rgb(18 14 22 / 0.62);
	}
</style>
