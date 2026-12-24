<script lang="ts">
	import { BlockTitle, Block, Card, Button, Preloader, Dialog, DialogButton } from 'konsta/svelte';
	import { bgImage } from '$lib/css';
	import { telegramTrpc } from '$lib/trpc/telegramClient';
	import { toast } from '$lib/stores/toast.svelte';
	import { fill, num, pick, t } from '$lib/app/texts';

	let { onHandedIn }: { onHandedIn: () => void } = $props();

	const DAY_MS = 24 * 60 * 60 * 1000;

	let wanted = $state<Awaited<ReturnType<typeof telegramTrpc.telegram.wanted.get.query>>>(null);
	let confirming = $state(false);
	let sending = $state(false);

	const problem = $derived(
		!wanted ? '' : wanted.claimed ? t.wanted.already : !wanted.funded ? t.wanted.broke : wanted.owned === 0 ? t.wanted.notOwned : ''
	);

	async function load() {
		// the store works without this block, so a failed load just leaves it out
		wanted = await telegramTrpc.telegram.wanted.get.query().catch(() => null);
	}

	function timeLeft(endsAt: string) {
		const days = Math.floor((new Date(endsAt).getTime() - Date.now()) / DAY_MS);
		return days < 1 ? t.wanted.lastDay : fill(pick(t.wanted.days, days), { count: days });
	}

	async function handIn() {
		if (!wanted) return;
		confirming = false;
		sending = true;
		try {
			const result = await telegramTrpc.telegram.wanted.handIn.mutate({ wantedId: wanted.id });
			if (result.ok) {
				toast.success(fill(t.wanted.done, { price: num(result.reward) }));
				onHandedIn();
			} else {
				toast.error({ over: t.wanted.over, banned: t.wanted.banned, already: t.wanted.already, not_owned: t.wanted.notOwned, no_funds: t.wanted.broke }[result.reason]);
			}
			await load();
		} catch {
			toast.error(t.wanted.failed);
		} finally {
			sending = false;
		}
	}

	load();
</script>

{#if wanted}
	<BlockTitle>{t.wanted.title}</BlockTitle>
	<Block>
		<Card outline class="m-0!">
			<div class="flex gap-4">
				{#if wanted.card.imageUrl}
					<div class="aspect-3/4 w-1/3 shrink-0 rounded-lg bg-cover bg-center" style={bgImage(wanted.card.imageUrl)}></div>
				{/if}
				<div class="flex flex-1 flex-col">
					<p class="text-lg font-bold text-black dark:text-white">{wanted.card.name} {wanted.card.rarityEmoji}</p>
					{#if wanted.card.subcategoryName}<p class="text-black/55 dark:text-white/55">{wanted.card.subcategoryEmoji} {wanted.card.subcategoryName}</p>{/if}
					<p class="mt-2 text-black dark:text-white">{fill(t.wanted.reward, { price: num(wanted.reward) })}</p>
					<p class="text-sm text-black/55 dark:text-white/55">{timeLeft(wanted.endsAt)}</p>
					<div class="flex-1"></div>
					{#if problem}
						<p class="mt-4 text-sm text-black/55 dark:text-white/55">{problem}</p>
					{:else}
						<Button rounded class="mt-4" disabled={sending} onClick={() => (confirming = true)}>
							{#if sending}
								<Preloader colors={{ iconIos: 'text-white', iconMaterial: 'text-white' }} class="h-4 w-4" />
							{:else}
								{t.wanted.handIn}
							{/if}
						</Button>
					{/if}
				</div>
			</div>
		</Card>
	</Block>

	<Dialog opened={confirming} onBackdropClick={() => (confirming = false)}>
		{#snippet title()}{t.wanted.confirmTitle}{/snippet}
		{fill(t.wanted.confirm, { name: wanted.card.name, price: num(wanted.reward) })}
		{#snippet buttons()}
			<DialogButton onClick={() => (confirming = false)}>{t.common.cancel}</DialogButton>
			<DialogButton strong onClick={handIn}>{t.common.confirm}</DialogButton>
		{/snippet}
	</Dialog>
{/if}
