<script lang="ts">
	import { lettering } from './lettering';

	let { text }: { text: string } = $props();
	const { src, width, height } = $derived(lettering(text));
</script>

<img {src} alt={text} {width} {height} />
