<script lang="ts">
	import { BlockFooter, List, ListItem, Navbar, NavbarBackLink, Page } from 'konsta/svelte';
	import { shownEffect, UPGRADES, upgradePrice, type UpgradeId } from '@girae/database/prestigeRules';
	import { telegramTrpc } from '#lib/trpc/telegramClient.ts';
	import { toast } from '#lib/stores/toast.svelte.ts';
	import { fill, num, t } from '#lib/app/texts.ts';
	import ActionBar from '../market/ActionBar.svelte';
	import type { Shop } from './PrestigeShop.svelte';

	let { id, shop, onBack, onBought, onPickCollection }: { id: UpgradeId; shop: Shop; onBack: () => void; onBought: (next?: 'collection') => Promise<void>; onPickCollection: () => void } = $props();

	let busy = $state(false);
	let texts = $derived(t.prestige.upgrades[id]);
	let level = $derived(shop.levels[id]);
	let price = $derived(upgradePrice(id, level));
	let short = $derived((price ?? 0) - shop.prestige);

	async function buy() {
		busy = true;
		try {
			const result = await telegramTrpc.telegram.prestige.buy.mutate({ id, level });
			if (!result.ok) toast.error(t.common.purchaseFailed);
			await onBought(result.ok && id === 'boost' && !shop.boosted ? 'collection' : undefined);
		} catch {
			toast.error(t.common.purchaseFailed);
		} finally {
			busy = false;
		}
	}
</script>

<Page class="pb-safe-24">
	<Navbar title={texts.name}>
		{#snippet left()}<NavbarBackLink text={t.store.title} onclick={onBack} />{/snippet}
		{#snippet right()}<div class="p-4 text-sm"><b>{num(shop.prestige)}</b> 🌀</div>{/snippet}
	</Navbar>
	<div class="px-4 pt-6 text-center text-lg font-semibold text-black dark:text-white">{fill(level || id === 'drawRate' || id === 'drawLimit' ? texts.now : texts.none, { value: shownEffect(id, level, shop) })}</div>
	<List strong outline>
		{#each UPGRADES[id].levels as _, i (i)}
			<ListItem title={fill(t.prestige.level, { level: i + 1 })} subtitle={fill(texts.value, { value: shownEffect(id, i + 1, shop) })} after={i < level ? t.store.owned : `${upgradePrice(id, i)} 🌀`} />
		{/each}
	</List>
	{#if id === 'boost' && level}
		<List strong outline>
			<ListItem link title={t.prestige.pickAnother} after={shop.boosted?.name ?? ''} onClick={onPickCollection} />
		</List>
	{/if}
	{#if price !== undefined}<BlockFooter>{t.prestige.noUndo}</BlockFooter>{/if}
</Page>

{#if price !== undefined}
	<ActionBar label={short > 0 ? fill(t.prestige.missing, { count: short }) : fill(t.prestige.buyLevel, { level: level + 1, price })} disabled={short > 0} {busy} onClick={buy} />
{/if}
