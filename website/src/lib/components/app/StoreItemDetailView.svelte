<script lang="ts">
	import { bgImage } from '#lib/css.ts';
	import { Page, Navbar, NavbarBackLink, Block, Button, Preloader, Dialog, DialogButton, List, ListItem } from 'konsta/svelte';
	import { telegramTrpc } from '#lib/trpc/telegramClient.ts';
	import { fill, num, t } from '#lib/app/texts.ts';
	import { wide } from '#lib/app/wide.svelte.ts';

	type Item = { id: number; title: string; description: string; price: number; itemURL: string; type: 'background' | 'sticker' | 'profile' };

	let {
		item,
		owned,
		balance,
		onBack,
		onChanged,
	}: {
		item: Item;
		owned: boolean;
		balance: number;
		onBack: () => void;
		onChanged: () => void;
	} = $props();

	let previewUrl = $state<string | null>(null);
	let purchasing = $state(false);
	let purchaseError = $state<string | null>(null);
	let showEquipPrompt = $state(false);

	$effect(() => {
		const { id, itemURL } = item;
		telegramTrpc.telegram.store.preview.query({ itemId: id })
			.then((result) => result?.url, () => undefined)
			.then((url) => { if (item.id === id) previewUrl = url ?? itemURL; });
	});

	let canAfford = $derived(balance >= item.price);

	async function buy() {
		purchasing = true;
		purchaseError = null;
		try {
			const result = await telegramTrpc.telegram.store.buy.mutate({ itemId: item.id });
			if (!result.ok) {
				purchaseError =
					result.reason === 'insufficient_funds' ? t.common.notEnoughCoins :
					result.reason === 'already_owned' ? t.store.alreadyOwned :
					t.store.itemNotFound;
				return;
			}
			showEquipPrompt = true;
			onChanged();
		} catch {
			purchaseError = t.common.purchaseFailed;
		} finally {
			purchasing = false;
		}
	}

	async function equip() {
		showEquipPrompt = false;
		try {
			await telegramTrpc.telegram.store.equip.mutate({ itemId: item.id, type: item.type });
		} catch {
			// the item is still owned either way; the next refresh shows what is really equipped
		}
		onChanged();
		onBack();
	}
</script>

<Page class="pb-safe-24">
	<Navbar title={item.title.length > 20 ? `${item.title.slice(0, 20)}...` : item.title}>	
		{#snippet left()}
			<NavbarBackLink onclick={onBack} />
		{/snippet}
	</Navbar>
	<Block>
		{#if previewUrl}
			<div class="mb-4 aspect-3/2 w-full rounded-lg bg-cover bg-center" style={bgImage(previewUrl)}></div>
		{:else}
			<div class="mb-4 flex aspect-3/2 w-full items-center justify-center rounded-lg bg-black/5 dark:bg-white/10">
				<Preloader />
			</div>
		{/if}
		<p class="text-black dark:text-white mb-5">{item.description}</p>

		{#if wide.current && !owned}
			<List strong inset class="mx-0! my-4!">
				<ListItem title={t.store.price} after={num(item.price)} />
				<ListItem title={t.store.youHave} after={num(balance)} />
			</List>
		{/if}
		{#if purchaseError}<p class="text-red-500">{purchaseError}</p>{/if}
		{#if !owned}
			<Button rounded disabled={!canAfford || purchasing} onClick={buy}>
				{#if purchasing}
					<Preloader colors={{ iconIos: 'text-white', iconMaterial: 'text-white' }} class="h-4 w-4" />
				{:else}
					{fill(t.common.buyFor, { price: num(item.price) })}
				{/if}
			</Button>
		{/if}
	</Block>
</Page>

<Dialog opened={showEquipPrompt}>
	{#snippet title()}{t.store.equipTitle}{/snippet}
	{fill(t.store.equipNow, { name: item.title })}
	{#if item.type === 'profile'}{t.store.backToStandard}{/if}
	{#snippet buttons()}
		<DialogButton onClick={() => { showEquipPrompt = false; onBack(); }}>{t.store.no}</DialogButton>
		<DialogButton strong onClick={equip}>{t.store.yes}</DialogButton>
	{/snippet}
</Dialog>
