<script lang="ts">
	import type { Snippet } from 'svelte';
	import { Segmented } from 'konsta/svelte';

	let { class: className = '', children }: { class?: string; children: Snippet } = $props();
</script>

<!-- konsta's dark theme draws a white pill with black text, ios draws a gray one with white text -->
<Segmented strong rounded class="[&_.k-segmented-strong-button-active]:dark:text-white! {className}" colors={{ strongHighlightBgIos: 'bg-white dark:bg-white/20' }}>
	{@render children()}
</Segmented>
