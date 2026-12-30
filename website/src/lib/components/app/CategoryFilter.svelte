<script lang="ts">
	import { Button } from 'konsta/svelte';
	import { t } from '#lib/app/texts.ts';

	// the discoteca has no category of its own, so its id is null. undefined is everything
	let { categories, value = $bindable() }: { categories: { id: number | null; name: string | null; emoji: string | null }[]; value: number | null | undefined } = $props();
</script>

{#snippet option(id: typeof value, label: string)}
	<Button small rounded inline tonal={value !== id} class="shrink-0" aria-pressed={value === id} onClick={() => (value = id)}>{label}</Button>
{/snippet}

{#if categories.length > 1}
	<div class="flex gap-2 overflow-x-auto px-4 py-3 [scrollbar-width:none] lg:flex-wrap lg:pt-5">
		{@render option(undefined, t.common.everything)}
		{#each categories as c (c.id)}
			{@render option(c.id, c.id === null ? `💿 ${t.discoteca.title}` : `${c.emoji} ${c.name}`)}
		{/each}
	</div>
{/if}
