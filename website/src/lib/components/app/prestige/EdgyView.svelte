<script lang="ts">
	import { Block, Navbar, NavbarBackLink, Page, Preloader } from 'konsta/svelte';
	import { EDGY_PRICE } from '@girae/database/prestigeRules';
	import { bgImage } from '$lib/css';
	import { telegramTrpc } from '$lib/trpc/telegramClient';
	import { toast } from '$lib/stores/toast.svelte';
	import { fill, num, t } from '$lib/app/texts';
	import ActionBar from '../market/ActionBar.svelte';

	let { prestige, onBack, onBought }: { prestige: number; onBack: () => void; onBought: () => Promise<void> } = $props();

	let previewUrl = $state<string>();
	let previewFailed = $state(false);
	let busy = $state(false);
	let short = $derived(EDGY_PRICE - prestige);

	telegramTrpc.telegram.prestige.previewEdgy.query()
		.then((result) => { if (result) previewUrl = result.url; else previewFailed = true; })
		.catch(() => (previewFailed = true));

	async function buy() {
		busy = true;
		try {
			const result = await telegramTrpc.telegram.prestige.buyEdgy.mutate();
			if (result.ok) toast.success(t.prestige.edgyBought);
			else toast.error(t.common.purchaseFailed);
			await onBought();
		} catch {
			toast.error(t.common.purchaseFailed);
		} finally {
			busy = false;
		}
	}
</script>

<Page class="pb-safe-24">
	<Navbar title={t.prestige.edgy}>
		{#snippet left()}<NavbarBackLink text={t.store.title} onclick={onBack} />{/snippet}
		{#snippet right()}<div class="p-4 text-sm"><b>{num(prestige)}</b> 🌀</div>{/snippet}
	</Navbar>
	<Block>
		{#if previewUrl}
			<div class="aspect-3/2 w-full rounded-lg bg-cover bg-center" style={bgImage(previewUrl)}></div>
		{:else}
			<div class="flex aspect-3/2 w-full items-center justify-center rounded-lg bg-black/5 dark:bg-white/10">
				{#if previewFailed}{t.inventory.noPreview}{:else}<Preloader />{/if}
			</div>
		{/if}
		<p class="mt-6 text-center text-lg font-semibold text-black dark:text-white">{t.prestige.edgyVideo}</p>
		<p class="mt-1 text-center text-sm">{t.prestige.edgyKeeps} {t.prestige.noUndo}</p>
	</Block>
</Page>

<ActionBar label={short > 0 ? fill(t.prestige.missing, { count: short }) : fill(t.prestige.buy, { price: EDGY_PRICE })} disabled={short > 0} {busy} onClick={buy} />
