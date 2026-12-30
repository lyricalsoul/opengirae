<script lang="ts">
	import { assetUrl } from '#lib/app/assets.ts';
	import { List, ListItem, Preloader } from 'konsta/svelte';
	import { MAX_FOLDERS } from '@girae/database/folderRules';
	import { telegramTrpc } from '#lib/trpc/telegramClient.ts';
	import type { Kind } from '#lib/app/shelf.svelte.ts';
	import { countOf, type Folders } from '#lib/app/folders.ts';
	import { fill, t } from '#lib/app/texts.ts';
	import LoadError from '../LoadError.svelte';

	let { kind, viewingUserId, onOpen }: { kind: Kind; viewingUserId?: number; onOpen: (id: number) => void } = $props();

	let all = $state<Folders['list']>();
	let failed = $state(false);
	const shown = $derived(all?.filter((f) => f.kind === kind) ?? []);

	function load() {
		failed = false;
		telegramTrpc.telegram.folders.list.query({ targetUserId: viewingUserId }).then((result) => (all = result)).catch(() => (failed = true));
	}
	load();
</script>

{#if failed}
	<LoadError onRetry={load} />
{:else if !all}
	<div class="flex justify-center p-8"><Preloader /></div>
{:else}
	{#if shown.length === 0}
		<div class="p-8 text-center text-black/55 dark:text-white/55">{viewingUserId !== undefined ? t.folders.noneTheirs : kind === 'cards' ? t.folders.none : t.folders.noneDisco}</div>
	{:else}
		<List strong inset class="mt-4! mb-0!">
			{#each shown as folder (folder.id)}
				<ListItem link title={folder.name} subtitle={countOf(folder.kind, folder.count)} onClick={() => onOpen(folder.id)}>
					{#snippet media()}
						<div class="flex h-14 w-20 items-center">
							{#each folder.covers as cover, i (i)}
								<img src={assetUrl(cover)} alt="" class="{kind === 'cards' ? 'aspect-3/4' : 'aspect-square'} w-10 {i ? '-ml-5' : ''} shrink-0 rounded-md object-cover shadow" />
							{/each}
						</div>
					{/snippet}
				</ListItem>
			{/each}
		</List>
	{/if}
	{#if viewingUserId === undefined && all.length > 0}<p class="px-8 pt-2 text-sm text-black/55 dark:text-white/55">{fill(t.folders.countOf, { count: all.length, max: MAX_FOLDERS })}</p>{/if}
{/if}
