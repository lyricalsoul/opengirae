<script lang="ts">
	import { pieces } from '#lib/guide.ts';

	// without `commands`, the page with every command, they stay plain text
	let { text, commands }: { text: string; commands?: string } = $props();
</script>

{#each pieces(text) as piece, i (i)}{#if piece.kind === 'command' && commands}<a href="{commands}#{piece.text.slice(1)}">{piece.text}</a
		>{:else if piece.kind === 'account'}<a href="https://t.me/{piece.text.slice(1)}">{piece.text}</a
		>{:else if piece.kind === 'code'}<code>{piece.text}</code>{:else if piece.kind === 'bold'}<b>{piece.text}</b
		>{:else if piece.kind === 'italic'}<i>{piece.text}</i>{:else}{piece.text}{/if}{/each}

<style>
	a,
	code {
		color: var(--command);
		font: inherit;
		font-weight: 800;
		text-decoration: none;
		white-space: nowrap;
	}
	a:hover {
		text-decoration: underline;
	}
	:global(.message) code {
		color: inherit;
		font-weight: inherit;
	}
</style>
