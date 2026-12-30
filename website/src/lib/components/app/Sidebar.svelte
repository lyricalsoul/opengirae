<script lang="ts" generics="Tab extends string">
	import type { Component } from 'svelte';
	import { MenuList, MenuListItem } from 'konsta/svelte';
	import { telegramTrpc } from '#lib/trpc/telegramClient.ts';
	import { auth } from '#lib/app/auth.svelte.ts';
	import { coins, t } from '#lib/app/texts.ts';
	import { saved } from '#lib/app/wide.svelte.ts';

	let {
		tabs,
		active,
		onOpen,
		onAccount,
	}: { tabs: { id: Tab; label: string; icon: Component<{ class?: string }> }[]; active: Tab; onOpen: (tab: Tab) => void; onAccount?: () => void } = $props();

	let name = $state(auth.player?.name ?? '');
	let balance = $state<number>();
	if (!auth.player) telegramTrpc.telegram.cards.myDisplayName.query().then((mine) => (name = mine)).catch(() => {});

	$effect(() => {
		saved.times;
		telegramTrpc.telegram.store.balance.query().then((result) => (balance = result)).catch(() => {});
	});
</script>

{#snippet who()}
	<span class="block truncate font-semibold">{name}</span>
	{#if balance !== undefined}<span class="block text-sm text-black/55 dark:text-white/55">{coins(balance)}</span>{/if}
{/snippet}

<nav class="flex h-full w-56 shrink-0 flex-col border-r border-black/10 bg-white pt-6 pb-4 text-black dark:border-white/10 dark:bg-white/5 dark:text-white">
	<p class="px-5 text-2xl font-bold">{t.common.appName}</p>
	<MenuList class="my-4!">
		{#each tabs as tab (tab.id)}
			<MenuListItem title={tab.label} active={active === tab.id} onclick={() => onOpen(tab.id)}>
				{#snippet media()}<tab.icon class="h-6 w-6" />{/snippet}
			</MenuListItem>
		{/each}
	</MenuList>
	{#if onAccount}
		<button type="button" onclick={onAccount} aria-label={t.login.account} class="mx-2 mt-auto cursor-pointer rounded-2xl px-3 py-2 text-left hover:bg-black/5 dark:hover:bg-white/10">{@render who()}</button>
	{:else}
		<div class="mt-auto px-5 py-2">{@render who()}</div>
	{/if}
</nav>
