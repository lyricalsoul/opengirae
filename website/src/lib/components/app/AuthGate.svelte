<script lang="ts">
	import { Button, Page, Preloader } from 'konsta/svelte';
	import { miniApp } from '@tma.js/sdk-svelte';
	import { page } from '$app/state';
	import { auth, chooseAccount, retry, type ProviderId } from '#lib/app/auth.svelte.ts';
	import { screenQuery } from '#lib/app/screens.ts';
	import { fill, t } from '#lib/app/texts.ts';
	import LoadError from './LoadError.svelte';

	const TELEGRAM_BOT = 'https://t.me/giraebot';
	const NAMES: Record<ProviderId, string> = { telegram: 'Telegram', discord: 'Discord' };
	const CONTINUE: Record<ProviderId, string> = { telegram: t.login.withTelegram, discord: t.login.withDiscord };

	let leaving = $state(false);

	function signInUrl(provider: ProviderId) {
		const screen = screenQuery(page.url.searchParams).toString();
		return `/api/player/${provider}/start${screen ? `?${screen}` : ''}`;
	}

	function signIn(provider: ProviderId) {
		leaving = true;
		location.assign(signInUrl(provider));
	}

	function close() {
		try {
			miniApp.close();
		} catch (e) {
			console.log('[login] could not close the app', e);
		}
	}
</script>

<!-- coming back with the browser's button restores the page as it was left -->
<svelte:window onpageshow={() => (leaving = false)} />

{#snippet choices()}
	{#each auth.providers as provider (provider)}
		<Button rounded large disabled={leaving} onClick={() => signIn(provider)}>{CONTINUE[provider]}</Button>
	{/each}
{/snippet}

{#snippet screen(title: string, text: string)}
	<h1 class="text-center text-2xl font-bold text-balance text-black dark:text-white">{title}</h1>
	<p class="mb-3 text-center whitespace-pre-line text-black/55 dark:text-white/55">{text}</p>
{/snippet}

{#snippet hint(text: string)}
	<p class="mt-2 text-center text-sm text-black/55 dark:text-white/55">{text}</p>
{/snippet}

<Page>
	<div class="mx-auto flex min-h-full w-full max-w-sm flex-col justify-center gap-2.5 p-6">
		{#if auth.gate === 'loading'}
			{#if auth.entering}
				<h1 class="text-center text-2xl font-bold text-balance text-black dark:text-white">
					{auth.surface === 'discord' ? t.login.enteringDiscord : t.login.entering}
				</h1>
			{/if}
			<div class="flex justify-center"><Preloader /></div>
		{:else if auth.gate === 'offline'}
			<LoadError onRetry={retry} />
		{:else if auth.gate === 'banned'}
			{@render screen(t.login.blocked, auth.banMessage || t.login.banned)}
		{:else if auth.gate === 'stale'}
			{@render screen(t.login.stale, t.login.staleText)}
			<Button rounded large onClick={close}>{t.common.close}</Button>
		{:else if auth.gate === 'denied'}
			{@render screen(t.login.denied, t.login.deniedText)}
			<Button rounded large onClick={retry}>{t.common.retry}</Button>
		{:else if auth.gate === 'never_played'}
			{#if auth.surface === 'telegram'}
				{@render screen(t.login.neverPlayed, t.login.neverInTelegram)}
				<Button rounded large onClick={close}>{t.common.close}</Button>
			{:else if auth.surface === 'discord'}
				{@render screen(t.login.neverPlayed, t.login.neverInDiscord)}
				<Button rounded large onClick={retry}>{t.common.retry}</Button>
				{@render hint(t.login.linkHere)}
			{:else if auth.provider === 'discord'}
				{@render screen(t.login.neverPlayed, t.login.neverDiscord)}
				<Button rounded large href={`https://discord.com/users/${auth.discordClientId}`}>{t.login.openDiscord}</Button>
				<Button rounded large tonal onClick={chooseAccount}>{t.login.otherAccount}</Button>
				{#if auth.providers.includes('telegram')}{@render hint(t.login.playOnTelegram)}{/if}
			{:else}
				{@render screen(t.login.neverPlayed, t.login.neverTelegram)}
				<Button rounded large href={TELEGRAM_BOT}>{t.common.openTelegram}</Button>
				<Button rounded large tonal onClick={chooseAccount}>{t.login.otherAccount}</Button>
				{#if auth.providers.includes('discord')}{@render hint(t.login.playOnDiscord)}{/if}
			{/if}
		{:else if auth.gate === 'failed'}
			{@render screen(t.login.failed, fill(t.login.failedText, { provider: NAMES[auth.provider ?? 'discord'] }))}
			{#if auth.surface === 'discord'}
				<Button rounded large onClick={retry}>{t.common.retry}</Button>
			{:else}
				<Button rounded large disabled={leaving} onClick={() => signIn(auth.provider!)}>{t.common.retry}</Button>
				<Button rounded large tonal onClick={chooseAccount}>{t.login.otherAccount}</Button>
			{/if}
		{:else if auth.providers.length === 0}
			<!-- no sign-in is set up on this deployment, so the app is telegram's alone -->
			<p class="text-center">{t.common.telegramOnly}</p>
			<a href={TELEGRAM_BOT} class="text-center text-blue-500">{t.common.openTelegram}</a>
		{:else if auth.gate === 'expired'}
			{@render screen(t.login.expired, t.login.expiredText)}
			{@render choices()}
		{:else}
			{@render screen(t.login.title, t.login.pitch)}
			{@render choices()}
			{@render hint(t.login.onlyId)}
		{/if}
	</div>
</Page>
