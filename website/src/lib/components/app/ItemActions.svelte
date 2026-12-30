<script lang="ts" module>
	export type ItemAction = { label: string; onClick: () => void; red?: boolean };
</script>

<script lang="ts">
	import { Actions, ActionsGroup, ActionsButton, ActionsLabel, List, ListButton } from 'konsta/svelte';
	import { LockFill } from 'framework7-icons/svelte';
	import { assetUrl } from '#lib/app/assets.ts';
	import { emojiOf, rarityOf, shapeOf, type WishItem } from '#lib/app/shelf.svelte.ts';
	import { t } from '#lib/app/texts.ts';
	import { wide } from '#lib/app/wide.svelte.ts';
	import SidePanel from './SidePanel.svelte';

	// what can be done with an item: a sheet from the bottom on a phone, a panel on the side on a computer
	let {
		item,
		actions,
		locked = false,
		faded = false,
		credit = '',
		onClose,
	}: { item: WishItem | undefined; actions: ItemAction[]; locked?: boolean; faded?: boolean; credit?: string; onClose: () => void } = $props();

	const red = { textIos: 'text-red-500', textMaterial: 'text-red-500' };
	const fade = $derived(faded ? 'grayscale opacity-60' : '');
</script>

{#if wide.current}
	{#if item}
		<SidePanel {onClose}>
			<div class="px-4 pt-3 text-black dark:text-white">
				{#if item.imageUrl}<img src={assetUrl(item.imageUrl)} alt={item.name} class="{shapeOf(item)} w-full rounded-2xl object-cover {fade}" />{/if}
				<p class="mt-4 text-xl font-bold">{item.name}</p>
				<p class="text-black/55 dark:text-white/55">{emojiOf(item)} {item.artistName ?? rarityOf(item)}{locked ? ` · ${t.cards.notTradable}` : ''}</p>
				{#if credit}<p class="mt-1 text-xs text-black/55 dark:text-white/55">{credit}</p>{/if}
			</div>
			<List strong inset class="my-5!">
				{#each actions as action (action.label)}
					<ListButton colors={action.red ? red : undefined} onClick={action.onClick}>{action.label}</ListButton>
				{/each}
			</List>
		</SidePanel>
	{/if}
{:else}
	<Actions opened={!!item} onBackdropClick={onClose}>
		<ActionsGroup>
			<ActionsLabel class="{credit ? 'h-34' : 'h-30'} w-full">
				{#if item}
					<div class="flex flex-col items-center justify-center gap-2 h-full w-full">
						{#if item.imageUrl}
							<div class="relative">
								<img src={assetUrl(item.imageUrl)} alt={item.name} class="ios:rounded-lg material:rounded {shapeOf(item)} w-15 object-cover {fade}" />
								{#if locked}<span class="absolute -top-1.5 -right-1.5 rounded-full bg-black/70 p-1 text-white" title={t.cards.notTradable}><LockFill class="h-3 w-3" /></span>{/if}
							</div>
						{/if}
						<span>{emojiOf(item)} {item.name}{item.artistName ? ` · ${item.artistName}` : ''}</span>
						{#if credit}<span class="text-xs">{credit}</span>{/if}
					</div>
				{/if}
			</ActionsLabel>
			{#each actions as action (action.label)}
				<ActionsButton colors={action.red ? red : undefined} onClick={action.onClick}>{action.label}</ActionsButton>
			{/each}
		</ActionsGroup>
		<ActionsGroup>
			<ActionsButton onClick={onClose}>{t.common.cancel}</ActionsButton>
		</ActionsGroup>
	</Actions>
{/if}
