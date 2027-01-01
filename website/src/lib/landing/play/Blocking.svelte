<script lang="ts">
	import { page } from '$app/state';
	import { fill } from '@girae/i18n';
	import type { SiteTexts } from '#lib/i18n.ts';

	let { name, onblock }: { name: string; onblock: () => void } = $props();
	const t = $derived((page.data.site as SiteTexts).player);
	let dialog = $state<HTMLDialogElement>();
	export const open = () => dialog?.showModal();
</script>

<dialog bind:this={dialog} aria-labelledby="blocking">
	<h2 class="title" id="blocking">{fill(t.blocking.title, { name })}</h2>
	<p>{fill(t.blocking.about, { name })}</p>
	<p>{t.blocking.undo}</p>
	<div class="row">
		<button class="btn red" onclick={() => { dialog?.close(); onblock(); }}>{t.menu.block}</button>
		<button class="link" onclick={() => dialog?.close()}>{t.cancel}</button>
	</div>
</dialog>

<style>
	.title {
		font-size: 2rem;
		overflow-wrap: anywhere;
	}
	p {
		margin-top: 0.8rem;
	}
</style>
