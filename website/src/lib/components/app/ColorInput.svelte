<script lang="ts">
	import { ListInput } from 'konsta/svelte';
	import { Xmark } from 'framework7-icons/svelte';

	// `value` is what is being typed, a full color or not yet. `clear` is there when having no color is a choice
	let { label, value, onInput, clear }: { label: string; value: string; onInput: (value: string) => void; clear?: { label: string; active: boolean; onclick: () => void } } = $props();
</script>

{#snippet rowLabel()}
	<span class="flex items-center gap-1.5">
		{label}
		{#if clear?.active}
			<button
				type="button"
				onclick={clear.onclick}
				aria-label={clear.label}
				class="flex h-4 w-4 items-center justify-center rounded-full bg-black/10 text-black/60 dark:bg-white/15 dark:text-white/60"
			><Xmark class="h-2.5 w-2.5" /></button>
		{/if}
	</span>
{/snippet}
<div class="mt-4 flex items-center gap-1.5">
	<input type="color" aria-label={label} {value} oninput={(e) => onInput(e.currentTarget.value)} class="h-10 w-10 shrink-0 appearance-none rounded-lg border border-black/10 [&::-webkit-color-swatch]:rounded-lg [&::-webkit-color-swatch]:border-none [&::-webkit-color-swatch-wrapper]:p-0 dark:border-white/15" />
	<div class="flex-1">
		<ListInput component="div" label={rowLabel} placeholder="#rrggbb" value={!clear || clear.active ? value : ''} oninput={(e: Event) => onInput((e.target as HTMLInputElement).value)} />
	</div>
</div>
