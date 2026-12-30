<script lang="ts">
	import { Block, Navbar, NavbarBackLink, Page, Preloader } from 'konsta/svelte';
	import { bgImage } from '#lib/css.ts';
	import { telegramTrpc } from '#lib/trpc/telegramClient.ts';
	import { toast } from '#lib/stores/toast.svelte.ts';
	import { fill, num, t } from '#lib/app/texts.ts';
	import ActionBar from '../market/ActionBar.svelte';
	import type { Design } from './PrestigeShop.svelte';

	let { design, prestige, onBack, onBought }: { design: Design; prestige: number; onBack: () => void; onBought: () => Promise<void> } = $props();

	let previewUrl = $state<string>();
	let previewFailed = $state(false);
	let busy = $state(false);
	let short = $derived(design.price - prestige);

	$effect(() => {
		telegramTrpc.telegram.inventory.render.query({ designId: design.id })
			.then((result) => { if (result) previewUrl = result.url; else previewFailed = true; })
			.catch(() => (previewFailed = true));
	});

	async function buy() {
		busy = true;
		try {
			const result = await telegramTrpc.telegram.prestige.buyDesign.mutate({ id: design.id, price: design.price });
			if (result.ok) toast.success(fill(t.prestige.designBought, { name: design.title }));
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
	<Navbar title={design.title}>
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
		<p class="mt-6 text-center text-lg font-semibold text-black dark:text-white">{design.description}</p>
		<p class="mt-1 text-center text-sm">{t.prestige.designKeeps} {t.store.backToStandard} {t.prestige.noUndo}</p>
	</Block>
</Page>

<ActionBar label={short > 0 ? fill(t.prestige.missing, { count: short }) : fill(t.prestige.buy, { price: design.price })} disabled={short > 0} {busy} onClick={buy} />
