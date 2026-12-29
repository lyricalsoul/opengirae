<script lang="ts">
	import { Toolbar, ToolbarPane, Button, Preloader } from 'konsta/svelte';

	let { label, note = '', disabled = false, busy = false, onClick, other }: { label: string; note?: string; disabled?: boolean; busy?: boolean; onClick: () => void; other?: { label: string; onClick: () => void } } = $props();
</script>

<Toolbar class="left-0 bottom-safe-19 fixed z-20 lg:absolute lg:bottom-0" innerClass="w-full!">
	<ToolbarPane class="h-auto! min-h-12 w-full items-center gap-3 py-1.5 pr-1.5 {note ? 'pl-4' : 'pl-1.5'}">
		{#if note}<p class="line-clamp-3 min-w-0 flex-1 text-xs">{note}</p>{/if}
		{#if other}<div class="flex-1"><Button rounded tonal disabled={busy} onClick={other.onClick}>{other.label}</Button></div>{/if}
		<div class={note ? 'max-w-1/2 shrink-0' : 'flex-1'}>
			<Button rounded disabled={disabled || busy} {onClick}>
				{#if busy}<Preloader colors={{ iconIos: 'text-white', iconMaterial: 'text-white' }} class="h-4 w-4" />{:else}{label}{/if}
			</Button>
		</div>
	</ToolbarPane>
</Toolbar>
