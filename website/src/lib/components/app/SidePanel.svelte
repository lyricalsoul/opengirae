<script lang="ts">
	import type { Snippet } from 'svelte';
	import { Link } from 'konsta/svelte';
	import { Xmark } from 'framework7-icons/svelte';
	import { t } from '#lib/app/texts.ts';

	// `bare` is for a view that already has its own page and way back
	let { onClose, bare = false, children }: { onClose: () => void; bare?: boolean; children: Snippet } = $props();
</script>

<svelte:window onkeydown={(e) => { if (e.key === 'Escape') onClose(); }} />

<!-- the page beside it makes room by looking for data-panel, see routes/app/+page.svelte -->
<aside data-panel class="bg-ios-light-surface dark:bg-ios-dark-surface fixed inset-y-0 right-0 z-30 w-88 overflow-y-auto border-l border-black/10 dark:border-white/10">
	{#if !bare}
		<div class="flex justify-end p-4 pb-0"><Link onClick={onClose} aria-label={t.common.close}><Xmark class="h-5 w-5" /></Link></div>
	{/if}
	{@render children()}
</aside>
