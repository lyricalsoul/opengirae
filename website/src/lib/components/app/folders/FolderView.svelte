<script lang="ts">
	import { Button, Link, Navbar, NavbarBackLink, Page, Preloader } from 'konsta/svelte';
	import { playerHtml } from '@girae/common/utilities/markdown';
	import { telegramTrpc } from '#lib/trpc/telegramClient.ts';
	import { toast } from '#lib/stores/toast.svelte.ts';
	import { countOf, type OpenFolder } from '#lib/app/folders.ts';
	import type { Kind, WishItem } from '#lib/app/shelf.svelte.ts';
	import { fill, t } from '#lib/app/texts.ts';
	import LoadError from '../LoadError.svelte';
	import WishlistActionsSheet from '../WishlistActionsSheet.svelte';
	import WishlistGrid from '../WishlistGrid.svelte';
	import FolderForm from './FolderForm.svelte';
	import FolderPicker from './FolderPicker.svelte';
	import FolderPicture from './FolderPicture.svelte';

	let { id, onBack }: { id: number; onBack: (kind?: Kind) => void } = $props();

	let folder = $state<OpenFolder>();
	let failed = $state(false);
	let open = $state<'edit' | 'add' | 'picture'>();
	let tapped = $state<WishItem>();

	function load() {
		failed = false;
		telegramTrpc.telegram.folders.get.query({ id }).then((result) => (folder = result)).catch(() => (failed = true));
	}
	load();

	function reorder(ids: number[]) {
		telegramTrpc.telegram.folders.reorder.mutate({ id, ids }).catch(() => {
			toast.error(t.cards.orderFailed);
			load();
		});
	}

	function takeOut(item: WishItem) {
		folder!.items = folder!.items.filter((i) => i.id !== item.id);
		telegramTrpc.telegram.folders.take.mutate({ id, ids: [item.id] }).catch(() => {
			toast.error(t.common.saveFailed);
			load();
		});
	}
</script>

<Page class="pb-safe-24">
	<Navbar title={folder?.name ?? ''}>
		{#snippet left()}<NavbarBackLink text={t.common.back} onclick={() => onBack(folder?.kind)} />{/snippet}
		{#snippet right()}
			{#if folder?.isMine}<Link onClick={() => (open = 'edit')}>{t.folders.edit}</Link>{/if}
		{/snippet}
	</Navbar>

	{#if failed}
		<LoadError onRetry={load} />
	{:else if !folder}
		<div class="flex justify-center p-8"><Preloader /></div>
	{:else}
		<div class="px-4 pt-4 text-center">
			<!-- playerHtml escapes everything but its own tags -->
			{#if folder.text}<p class="mb-1 wrap-break-word whitespace-pre-line text-black dark:text-white">{@html playerHtml(folder.text)}</p>{/if}
			<p class="text-sm text-black/55 dark:text-white/55">{fill(t.folders.idIs, { id: folder.id, count: countOf(folder.kind, folder.items.length) })}</p>
		</div>
		{#if folder.isMine}
			<div class="flex gap-3 px-4 pt-4">
				<Button rounded large onClick={() => (open = 'add')}>{folder.kind === 'cards' ? t.folders.addCards : t.folders.addItems}</Button>
				<Button rounded large tonal onClick={() => (open = 'picture')}>{t.folders.picture}</Button>
			</div>
		{/if}
		{#if folder.items.length === 0}
			<div class="p-8 text-center text-black/55 dark:text-white/55">{t.folders.empty}</div>
		{:else}
			<WishlistGrid bind:items={folder.items} reorderable={folder.isMine} onOpen={(item) => (tapped = item)} onReorder={reorder} />
			{#if folder.isMine && folder.items.length > 1}<p class="px-4 text-sm text-black/55 dark:text-white/55">{t.folders.drag}</p>{/if}
		{/if}
	{/if}
</Page>

<WishlistActionsSheet card={tapped} onClose={() => (tapped = undefined)} onTakeOut={folder?.isMine ? takeOut : undefined} />

{#if folder?.isMine}
	<FolderForm opened={open === 'edit'} {folder} onClose={() => (open = undefined)} onRemoved={() => onBack(folder?.kind)} onSaved={() => { open = undefined; load(); }} />
	<FolderPicker opened={open === 'add'} {folder} onClose={() => (open = undefined)} onAdded={(items) => { folder!.items = [...folder!.items, ...items]; open = undefined; }} />
	<FolderPicture opened={open === 'picture'} {folder} onClose={() => (open = undefined)} onSaved={(colors) => { folder!.colors = colors; open = undefined; }} />
{/if}
