<script lang="ts">
	import './app.css';
	import { untrack } from 'svelte';
	import { init, retrieveLaunchParams, miniApp, useSignal } from '@tma.js/sdk-svelte';
	import { App } from 'konsta/svelte';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { HTML_LANG } from '#lib/i18n.ts';
	import AppToast from '#lib/components/app/AppToast.svelte';
	import AuthGate from '#lib/components/app/AuthGate.svelte';
	import { auth, startAuth } from '#lib/app/auth.svelte.ts';
	import { detectSurface, type Surface } from '#lib/app/credentials.ts';
	import { screenFromLink } from '#lib/app/screens.ts';
	import { telegramTrpc } from '#lib/trpc/telegramClient.ts';
	import { locale, useLanguage } from '#lib/app/texts.ts';

	let { children, data } = $props();
	const authBypassed = data.authBypassed;

	let isDark = $state(typeof window !== 'undefined' && window.matchMedia('(prefers-color-scheme: dark)').matches);

	function linkedScreen(surface: Surface, query: Pick<URLSearchParams, 'get' | 'has'>): URLSearchParams {
		if (query.has('id')) return new URLSearchParams();
		if (surface === 'discord') return screenFromLink(query.get('custom_id'));
		if (surface !== 'telegram') return new URLSearchParams();
		try {
			const start = retrieveLaunchParams().tgWebAppStartParam;
			return new URLSearchParams(start ? { id: start } : {});
		} catch (e) {
			console.log('[startParam] could not read the linked page', e);
			return new URLSearchParams();
		}
	}

	async function openGate(surface: Surface) {
		const url = new URL(page.url.href);
		const [login, provider] = [url.searchParams.get('login'), url.searchParams.get('with')];
		// said once: a reload shouldn't say it again
		url.searchParams.delete('login');
		url.searchParams.delete('with');
		for (const [key, value] of linkedScreen(surface, page.url.searchParams)) url.searchParams.set(key, value);
		try {
			// the tabs read `id` once, when they mount, so it has to be in place before they do
			if (url.search !== page.url.search) await goto(`${url.pathname}${url.search}`, { replace: true, reset: false });
		} catch (e) {
			console.log('[startParam] could not open the linked page', e);
		}
		await startAuth(data.login, login, provider);
	}

	async function openBypassed() {
		try {
			const chosen = await telegramTrpc.telegram.cards.myLanguage.query(undefined, { signal: AbortSignal.timeout(3000) });
			if (chosen) useLanguage(chosen);
		} catch (e) {
			console.log('[language] could not read the chosen one', e);
		}
		auth.gate = 'ready';
	}

	$effect(() => {
		if (authBypassed) {
			untrack(openBypassed);
			return;
		}

		const surface = detectSurface();
		if (surface === 'telegram') {
			try {
				init();
			} catch (e) {
				console.log('[theme] init() failed', e);
			}
		}
		untrack(() => openGate(surface));
		if (surface !== 'telegram') return;

		try {
			miniApp.mount();
			const darkSignal = useSignal(miniApp.isDark);
			return darkSignal.subscribe((value) => {
				isDark = value;
			});
		} catch (e) {
			console.log('[theme] miniApp.mount() failed', e);
		}
	});

	$effect(() => {
		// the session brings the /idioma choice right before the gate changes
		if (auth.gate !== 'loading') document.documentElement.lang = HTML_LANG[locale];
	});

	$effect(() => {
		document.documentElement.classList.toggle('dark', isDark);
	});
</script>

<App theme="ios">
	{#if auth.gate === 'ready'}
		{@render children()}
	{:else}
		<!-- keyed: the texts are read once, and the language may have just changed -->
		{#key auth.gate}<AuthGate />{/key}
	{/if}
	<AppToast />
</App>
