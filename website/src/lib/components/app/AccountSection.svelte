<script lang="ts">
	import { BlockTitle, Dialog, DialogButton, List, ListButton, ListItem, Preloader } from 'konsta/svelte';
	import { auth, signOut } from '#lib/app/auth.svelte.ts';
	import { t } from '#lib/app/texts.ts';

	let asking = $state(false);
	let busy = $state(false);

	const VIA: Record<string, string> = { telegram: t.login.viaTelegram, discord: t.login.viaDiscord, web: t.login.viaWeb };
	const red = { textIos: 'text-red-500', textMaterial: 'text-red-500' };

	async function leave(everywhere: boolean) {
		if (busy) return;
		busy = true;
		try {
			await signOut(everywhere);
		} finally {
			busy = false;
			asking = false;
		}
	}
</script>

<BlockTitle>{t.login.account}</BlockTitle>
<List strong inset>
	<ListItem title={auth.player?.name ?? ''} subtitle={VIA[auth.player?.platform ?? ''] ?? ''} />
</List>
<List strong inset>
	<ListButton colors={red} onClick={() => leave(false)}>{t.login.signOut}</ListButton>
	<ListButton colors={red} onClick={() => (asking = true)}>{t.login.signOutAll}</ListButton>
</List>

<Dialog opened={asking} onBackdropClick={busy ? undefined : () => (asking = false)}>
	{#snippet title()}{t.login.signOutAllAsk}{/snippet}
	<p>{t.login.signOutAllText}</p>
	{#snippet buttons()}
		<DialogButton disabled={busy} onClick={() => (asking = false)}>{t.common.cancel}</DialogButton>
		<DialogButton strong disabled={busy} class="bg-red-600! text-white!" onClick={() => leave(true)}>
			{#if busy}<Preloader class="h-4 w-4" />{:else}{t.login.signOut}{/if}
		</DialogButton>
	{/snippet}
</Dialog>
