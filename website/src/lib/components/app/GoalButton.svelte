<script lang="ts">
	import { telegramTrpc } from '$lib/trpc/telegramClient';
	import { toast } from '$lib/stores/toast.svelte';
	import type { Kind } from '$lib/app/shelf.svelte';
	import { t } from '$lib/app/texts';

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

<button onclick={toggle} aria-label={isGoal ? t.collections.removeGoal : t.collections.addGoal} class="px-2 text-xl">{isGoal ? '⭐' : '☆'}</button>
