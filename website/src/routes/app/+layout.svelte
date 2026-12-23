<script lang="ts">
	import './app.css';
	import { untrack } from 'svelte';
	import { init, retrieveRawInitData, retrieveLaunchParams, miniApp, useSignal } from '@tma.js/sdk-svelte';
	import { App, Page as KonstaPage, Preloader } from 'konsta/svelte';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { HTML_LANG } from '$lib/i18n';
	import AppToast from '$lib/components/app/AppToast.svelte';
	import { telegramTrpc } from '$lib/trpc/telegramClient';
	import { locale, t, useLanguage } from '$lib/app/texts';

	let { children, data } = $props();
	const authBypassed = data.authBypassed;

	type GateState = 'loading' | 'ready' | 'no-init-data';
	let gateState = $state<GateState>('loading');
	
	let isDark = $state(typeof window !== 'undefined' && window.matchMedia('(prefers-color-scheme: dark)').matches);

	async function applyLanguage() {
		try {
			const chosen = await telegramTrpc.telegram.cards.myLanguage.query(undefined, { signal: AbortSignal.timeout(3000) });
			if (chosen) useLanguage(chosen);
		} catch (e) {
			console.log('[language] could not read the chosen one', e);
		}
		document.documentElement.lang = HTML_LANG[locale];
	}

	async function openGate() {
		try {
			if (!retrieveRawInitData()) {
				gateState = 'no-init-data';
				return;
			}
		} catch {
			gateState = 'no-init-data';
			return;
		}

		try {
			const startParam = retrieveLaunchParams().tgWebAppStartParam;
			if (startParam && !page.url.searchParams.has('id')) {
				const url = new URL(page.url);
				url.searchParams.set('id', startParam);
				// the tabs read `id` once, when they mount, so it has to be in place before they do
				await goto(url, { replaceState: true, noScroll: true, keepFocus: true });
			}
		} catch (e) {
			console.log('[startParam] could not open the linked page', e);
		}
		await applyLanguage();
		gateState = 'ready';
	}

	$effect(() => {
		if (authBypassed) {
			untrack(applyLanguage).then(() => (gateState = 'ready'));
			return;
		}

		try {
			init();
		} catch (e) {
			console.log('[theme] init() failed', e);
		}
		untrack(openGate);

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
		document.documentElement.classList.toggle('dark', isDark);
	});
</script>

<App theme="ios">
	{#if gateState === 'loading'}
		<KonstaPage>
			<div class="flex h-full items-center justify-center"><Preloader /></div>
		</KonstaPage>
	{:else if gateState === 'no-init-data'}
		<KonstaPage>
			<div class="flex h-full flex-col items-center justify-center gap-2 p-4 text-center">
				<p>{t.common.telegramOnly}</p>
				<a href="https://t.me/giraebot" class="text-blue-500">{t.common.openTelegram}</a>
			</div>
		</KonstaPage>
	{:else}
		{@render children()}
	{/if}
	<AppToast />
</App>
