<script lang="ts">
	import { untrack } from 'svelte';
	import { BlockTitle, Dialog, DialogButton, Link, List, ListButton, ListInput, Navbar, Page, Popup, SegmentedButton } from 'konsta/svelte';
	import { MAX_FOLDER_NAME, MAX_FOLDER_TEXT } from '@girae/database/folderRules';
	import { telegramTrpc } from '#lib/trpc/telegramClient.ts';
	import { toast } from '#lib/stores/toast.svelte.ts';
	import { refusal, type OpenFolder } from '#lib/app/folders.ts';
	import { shelf, type Kind } from '#lib/app/shelf.svelte.ts';
	import { fill, t } from '#lib/app/texts.ts';
	import Segments from '../Segments.svelte';

	// without a folder it makes a new one
	let { opened, folder, onClose, onSaved, onRemoved }: { opened: boolean; folder?: OpenFolder; onClose: () => void; onSaved: (id: number) => void; onRemoved?: () => void } = $props();

	let name = $state('');
	let kind = $state<Kind>('cards');
	let text = $state('');
	let busy = $state(false);
	let asking = $state(false);
	const locked = $derived(!!folder && folder.items.length > 0);

	$effect(() => {
		if (!opened) return;
		untrack(() => {
			name = folder?.name ?? '';
			kind = folder?.kind ?? shelf.kind;
			text = folder?.text ?? '';
		});
	});

	async function save() {
		busy = true;
		try {
			const changes = { name, kind, text };
			const api = telegramTrpc.telegram.folders;
			const result = folder ? { id: folder.id, ...(await api.update.mutate({ id: folder.id, ...changes })) } : await api.create.mutate(changes);
			if (result.ok) onSaved(result.id);
			else toast.error(refusal(result.reason));
		} catch {
			toast.error(t.common.saveFailed);
		} finally {
			busy = false;
		}
	}

	async function remove() {
		busy = true;
		try {
			await telegramTrpc.telegram.folders.remove.mutate({ id: folder!.id });
			onRemoved?.();
		} catch {
			toast.error(t.common.saveFailed);
		} finally {
			busy = false;
			asking = false;
		}
	}
</script>

<Popup {opened} onBackdropClick={onClose} inert={!opened}>
	{#if opened}
		<Page>
			<Navbar title={folder ? t.folders.editTitle : t.folders.createTitle}>
				{#snippet left()}<Link onClick={onClose}>{t.common.cancel}</Link>{/snippet}
				{#snippet right()}
					<Link class={busy || !name.trim() ? 'pointer-events-none opacity-40' : ''} onClick={save}>{folder ? t.folders.save : t.folders.createDone}</Link>
				{/snippet}
			</Navbar>
			<List strong inset class="mt-4! mb-0!">
				<ListInput label={t.folders.name} value={name} maxlength={MAX_FOLDER_NAME} oninput={(e: Event) => (name = (e.target as HTMLInputElement).value)} />
				<ListInput label={t.folders.text} type="textarea" inputClass="h-24! resize-none" placeholder={t.folders.textHint} value={text} maxlength={MAX_FOLDER_TEXT} oninput={(e: Event) => (text = (e.target as HTMLTextAreaElement).value)} />
			</List>
			<p class="px-8 pt-2 text-sm text-black/55 dark:text-white/55 text-right">{text.length}/{MAX_FOLDER_TEXT}</p>
			{#if shelf.hasDiscoteca}
				<BlockTitle class="mb-3!">{t.folders.kind}</BlockTitle>
				<div class="px-4 {locked ? 'pointer-events-none opacity-40' : ''}" inert={locked}>
					<Segments>
						<SegmentedButton active={kind === 'cards'} onClick={() => (kind = 'cards')}>{t.cards.title}</SegmentedButton>
						<SegmentedButton active={kind === 'discoteca'} onClick={() => (kind = 'discoteca')}>{t.discoteca.title}</SegmentedButton>
					</Segments>
				</div>
				<p class="px-8 pt-2 text-sm text-black/55 dark:text-white/55">{locked ? t.folders.kindLocked : t.folders.kindHint}</p>
			{/if}
			{#if folder}
				<List strong inset><ListButton colors={{ textIos: 'text-red-500', textMaterial: 'text-red-500' }} onClick={() => (asking = true)}>{t.folders.remove}</ListButton></List>
			{/if}
		</Page>
	{/if}
</Popup>

<Dialog opened={asking} onBackdropClick={() => (asking = false)}>
	{#snippet title()}{fill(t.folders.removeAsk, { name: folder?.name ?? '' })}{/snippet}
	<p class="text-black dark:text-white">{t.folders.removeNote}</p>
	{#snippet buttons()}
		<DialogButton disabled={busy} onClick={() => (asking = false)}>{t.common.cancel}</DialogButton>
		<DialogButton strong disabled={busy} class="bg-red-600! text-white!" onClick={remove}>{t.folders.removeDone}</DialogButton>
	{/snippet}
</Dialog>
