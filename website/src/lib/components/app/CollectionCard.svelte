<script lang="ts">
	import { bgImage } from '#lib/css.ts';
	import { Card, Progressbar, Chip } from 'konsta/svelte';
	import GoalButton from './GoalButton.svelte';
	import type { Group, Kind } from '#lib/app/shelf.svelte.ts';
	import { fill, t } from '#lib/app/texts.ts';

	let { kind, collection, onOpen, onGoalChanged }: { kind: Kind; collection: Group; onOpen: (c: Group) => void; onGoalChanged: (isGoal: boolean) => void } = $props();

	let complete = $derived(collection.owned === collection.total && collection.total > 0);
</script>

{#snippet goal()}
	{#if collection.isGoal !== undefined}<GoalButton {kind} id={collection.id} isGoal={collection.isGoal} onChanged={onGoalChanged} />{/if}
{/snippet}

<Card outline class="lg:m-0! lg:cursor-pointer" onclick={() => onOpen(collection)}>
	{#snippet header()}
		{#if collection.imageUrl}
			<div
				class="ios:-mx-4 ios:-mt-4 ios:-mb-4 material:rounded-xl flex h-48 lg:h-36 items-end overflow-hidden bg-cover bg-center font-bold text-white"
				style={bgImage(collection.imageUrl)}
			>
				<div class="flex w-full items-center gap-2 bg-linear-to-t from-black/70 to-transparent p-4 pt-16 text-2xl lg:text-lg">
					{collection.name}
					{#if complete}<Chip outline>{t.collections.complete}</Chip>{/if}
					{@render goal()}
				</div>
			</div>
		{:else}
			<div class="flex items-center gap-2 font-bold text-black dark:text-white">
				<span class="text-xl">{collection.name}</span>
				{#if complete}<Chip outline>{t.collections.complete}</Chip>{/if}
				{@render goal()}
			</div>
		{/if}
	{/snippet}
	{#if collection.subtitle}<div class="mb-3 text-gray-500">{collection.subtitle}</div>{/if}
	<Progressbar progress={collection.total > 0 ? collection.owned / collection.total : 0} />
	<div class="mt-2 flex justify-between">
		<span>{fill((kind === 'cards' ? t.collections : t.discoteca).progress, { owned: collection.owned, total: collection.total })}</span>
		<span>{collection.total > 0 ? Math.round((collection.owned / collection.total) * 100) : 0}%</span>
	</div>
</Card>
