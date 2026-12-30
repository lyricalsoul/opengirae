<script lang="ts">
	import { Page, Navbar, Preloader } from 'konsta/svelte';
	import { telegramTrpc } from '#lib/trpc/telegramClient.ts';
	import ShelfView from './ShelfView.svelte';
	import LoadError from './LoadError.svelte';
	import { shelf } from '#lib/app/shelf.svelte.ts';
	import { t } from '#lib/app/texts.ts';

	let { viewingUserId }: { viewingUserId?: number } = $props();

	let targetInfo = $state<{ displayName: string; isSelf: boolean; viewable: boolean } | undefined>(undefined);
	let targetFailed = $state(false);
	async function loadTarget() {
		if (viewingUserId === undefined) return;
		targetFailed = false;
		try {
			targetInfo = await telegramTrpc.telegram.cards.targetInfo.query({ targetUserId: viewingUserId });
		} catch {
			targetFailed = true;
		}
	}
	loadTarget();
	let readOnly = $derived(!!targetInfo && !targetInfo.isSelf);
	let blocked = $derived(!!targetInfo && !targetInfo.viewable);
	let targetReady = $derived(viewingUserId === undefined || !!targetInfo);
</script>

{#if viewingUserId !== undefined && !targetReady}
	<Page class="pb-safe-24">
		<Navbar title={t.cards.title} />
		{#if targetFailed}
			<LoadError onRetry={loadTarget} />
		{:else}
			<div class="flex justify-center p-8"><Preloader /></div>
		{/if}
	</Page>
{:else if blocked}
	<Page class="pb-safe-24">
		<Navbar title={t.cards.title} />
		<div class="flex h-full flex-col items-center justify-center gap-2 p-4 text-center">
			<p>{t.cards.private}</p>
		</div>
	</Page>
{:else}
	{#key shelf.kind}
		<ShelfView kind={shelf.kind} viewingUserId={readOnly ? viewingUserId : undefined} viewingName={targetInfo?.displayName} />
	{/key}
{/if}
