<script lang="ts">
	import { telegramTrpc } from '#lib/trpc/telegramClient.ts';
	import { coins } from '#lib/app/texts.ts';

	let balance = $state<number | undefined>(undefined);
	// purely decorative - a failed lookup just leaves the badge out
	telegramTrpc.telegram.store.balance.query().then((result) => (balance = result)).catch(() => {});
</script>

{#if balance !== undefined}<div class="p-4 text-sm whitespace-nowrap lg:hidden">{coins(balance)}</div>{/if}
