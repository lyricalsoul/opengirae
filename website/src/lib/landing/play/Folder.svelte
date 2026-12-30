<script lang="ts">
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { fill, type Locale } from '@girae/i18n';
	import { cleanFolderName, folderNameProblem, MAX_FOLDER_NAME } from '@girae/database/folderRules';
	import { localized, type SiteTexts } from '#lib/i18n.ts';
	import type { FolderPage } from '#lib/server/player/shelf.ts';
	import { telegramTrpc } from '#lib/trpc/telegramClient.ts';
	import { changes } from './act.svelte';
	import Tiles from './Tiles.svelte';

	let { folder }: { folder: FolderPage } = $props();
	const locale = $derived(page.data.locale as Locale);
	const t = $derived((page.data.site as SiteTexts).cards);
	const all = $derived(`${localized('/beta/cards', locale)}?ver=pastas`);
	const act = changes(() => t.failed);

	let renaming = $state<HTMLDialogElement>();
	let removing = $state<HTMLDialogElement>();
	let name = $state('');
	const askName = () => {
		name = folder.name;
		renaming?.showModal();
	};
	const rename = (e: SubmitEvent) => {
		e.preventDefault();
		void act.run(async () => {
			const wanted = cleanFolderName(name);
			const problem = folderNameProblem(wanted);
			const result = problem ? { ok: false as const, reason: problem } : await telegramTrpc.telegram.folders.update.mutate({ id: folder.id, name: wanted });
			if (!result.ok) return t.refusals[result.reason as keyof typeof t.refusals] ?? t.failed;
			renaming?.close();
		});
	};
	const remove = () => {
		removing?.close();
		void act.run(async () => {
			await telegramTrpc.telegram.folders.remove.mutate({ id: folder.id });
			await goto(all);
		});
	};
</script>

<section>
	<a href={all}>{t.views.pastas}</a>
	<h1 class="title">{folder.name}</h1>
	<div class="do">
		<button class="link" onclick={askName} disabled={act.busy}>{t.folders.rename}</button>
		<a href="/app?id=pastas" data-sveltekit-reload>{t.folders.inApp}</a>
		<button class="link" onclick={() => removing?.showModal()} disabled={act.busy}>{t.folders.remove}</button>
	</div>
	<p class="said" role="status">{act.said}</p>
	{#if folder.items.length}<Tiles items={folder.items} />{:else}<p>{t.none.folder}</p>{/if}
</section>

<dialog bind:this={renaming} aria-labelledby="rename">
	<form onsubmit={rename}>
		<h2 id="rename">{t.folders.rename}</h2>
		<label>{t.folders.name}<input maxlength={MAX_FOLDER_NAME} required bind:value={name} /></label>
		<p role="alert">{act.said}</p>
		<div class="row">
			<button class="btn pink" disabled={act.busy}>{t.folders.save}</button>
			<button class="link" type="button" onclick={() => renaming?.close()}>{t.cancel}</button>
		</div>
	</form>
</dialog>

<dialog bind:this={removing} aria-labelledby="remove">
	<h2 id="remove">{fill(t.folders.removeAsk, { name: folder.name })}</h2>
	<p>{t.folders.removeNote}</p>
	<div class="row">
		<button class="btn red" onclick={remove}>{t.folders.remove}</button>
		<button class="link" onclick={() => removing?.close()}>{t.cancel}</button>
	</div>
</dialog>

<style>
	section {
		padding: 1.3rem var(--gut) 4rem;
	}
	a {
		display: inline-flex;
		align-items: center;
		min-height: 2.75rem;
		font-weight: 700;
	}
	.do {
		display: flex;
		flex-wrap: wrap;
		gap: 0 1.5rem;
		margin: 0.4rem 0 1.4rem;
	}
	.said {
		font-weight: 700;
	}
	.said:not(:empty) {
		margin-bottom: 1rem;
	}
	dialog p:not(:empty) {
		margin-top: 1rem;
	}
</style>
