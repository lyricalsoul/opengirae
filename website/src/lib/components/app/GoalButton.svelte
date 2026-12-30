<script lang="ts">
	import { telegramTrpc } from '#lib/trpc/telegramClient.ts';
	import { Star, StarFill } from 'framework7-icons/svelte';
	import { toast } from '#lib/stores/toast.svelte.ts';
	import type { Kind } from '#lib/app/shelf.svelte.ts';
	import { t } from '#lib/app/texts.ts';

	let { kind, id, isGoal, onChanged }: { kind: Kind; id: number; isGoal: boolean; onChanged: (isGoal: boolean) => void } = $props();

	async function toggle(e: Event) {
		e.stopPropagation();
		const { goalAdd, goalRemove } = telegramTrpc.telegram[kind];
		try {
			await (isGoal ? goalRemove : goalAdd).mutate({ id });
			onChanged(!isGoal);
		} catch {
			toast.error(t.collections.goalFailed);
		}
	}
</script>

<button onclick={toggle} aria-label={isGoal ? t.collections.removeGoal : t.collections.addGoal} class="px-2 {isGoal ? 'text-primary' : 'text-black/55 dark:text-white/55'}">{#if isGoal}<StarFill class="h-5 w-5" />{:else}<Star class="h-5 w-5" />{/if}</button>
