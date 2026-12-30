<script lang="ts">
	import { page } from '$app/state';
	import { LOCALES, type Locale } from '@girae/i18n';
	import { HTML_LANG, localized, type SiteTexts } from '$lib/i18n';
	import type { SettingsPage } from '$lib/server/player/profile';
	import { telegramTrpc } from '$lib/trpc/telegramClient';
	import { changes, signOut } from './act.svelte';

	let { shown }: { shown: SettingsPage } = $props();
	const locale = $derived(page.data.locale as Locale);
	const site = $derived(page.data.site as SiteTexts);
	const t = $derived(site.profile.settings);
	const LANGUAGES: Record<Locale, string> = { pt: 'Português', en: 'English' };
	const signsInWith = $derived(new Intl.ListFormat(HTML_LANG[locale]).format(shown.platforms.map((p) => t.platforms[p])));

	const act = changes(() => site.profile.failed);
	const { inventory, notices } = telegramTrpc.telegram;
	const setVisible = (visible: boolean) => act.run(async () => void (await inventory.saveSettings.mutate({ isPrivate: !visible })));
	const setAlert = (drawsFull: boolean) => act.run(async () => void (await notices.setAlerts.mutate({ drawsFull })));
	const setLanguage = (language: Locale) => act.run(async () => {
		await inventory.saveSettings.mutate({ language });
		location.assign(`${page.url.pathname}?lang=${language}`);
	});

	let dialog = $state<HTMLDialogElement>();
	let problem = $state('');
	async function leave(everywhere: boolean) {
		dialog?.close();
		problem = (await signOut(localized('/beta/entrar', locale), everywhere)) ? '' : site.draw.signOutFailed;
	}
</script>

<section>
	<a class="link" href={localized('/beta/perfil', locale)}>{site.profile.editor.back}</a>
	<h1 class="title">{t.title}</h1>
	<p role="status">{act.said || problem}</p>
	<div class="group">
		<h2>{t.privacy}</h2>
		<label>{t.visible}<input type="checkbox" role="switch" checked={!shown.isPrivate} disabled={act.busy} onchange={(e) => setVisible(e.currentTarget.checked)} /></label>
	</div>
	<div class="group">
		<h2>{t.siteAndBot}</h2>
		<label>{t.drawsFull}<input type="checkbox" role="switch" checked={shown.drawsFull} disabled={act.busy} onchange={(e) => setAlert(e.currentTarget.checked)} /></label>
		<label>{t.language}
			<select value={locale} disabled={act.busy} onchange={(e) => setLanguage(e.currentTarget.value as Locale)}>
				{#each LOCALES as l (l)}<option value={l} lang={HTML_LANG[l]}>{LANGUAGES[l]}</option>{/each}
			</select>
		</label>
	</div>
	<div class="group">
		<h2>{t.account}</h2>
		<p>{t.signIn}<span>{signsInWith}</span></p>
		<div class="out">
			<button class="btn red" onclick={() => leave(false)}>{t.signOut}</button>
			<button class="btn red" onclick={() => dialog?.showModal()}>{t.everywhere}</button>
		</div>
	</div>
</section>

<dialog bind:this={dialog} aria-labelledby="everywhere">
	<h2 id="everywhere">{t.askEverywhere}</h2>
	<p>{t.aboutEverywhere}</p>
	<div class="row">
		<button class="btn red" onclick={() => leave(true)}>{t.confirm}</button>
		<button class="link" onclick={() => dialog?.close()}>{site.store.cancel}</button>
	</div>
</dialog>

<style>
	section {
		max-width: 44rem;
		margin: 0 auto;
		padding: 1.6rem 1.25rem 3.5rem;
	}
	.link {
		display: inline-flex;
		align-items: center;
	}
	.title {
		margin-top: 0.4rem;
		font-size: clamp(2rem, 4vw, 3rem);
	}
	section > p {
		min-height: 1.6em;
		font-weight: 700;
	}
	.group {
		padding-block: 1.4rem 1.6rem;
		border-top: 3px solid var(--fg);
	}
	.group h2 {
		margin-bottom: 0.4rem;
		font-size: 1.5rem;
	}
	.group > :is(label, p) {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 1.25rem;
		max-width: none;
		min-height: 3.75rem;
		margin: 0;
		padding-block: 0.4rem;
		font-weight: 600;
		line-height: 1.3;
	}
	.group select {
		width: auto;
		margin: 0;
	}
	.out {
		display: flex;
		flex-wrap: wrap;
		gap: 0.8rem;
		margin: 0.8rem -4px 0;
	}
	[role='switch'] {
		position: relative;
		flex: none;
		width: 3.4rem;
		min-height: 0;
		height: 1.9rem;
		margin: 0;
		padding: 0;
		border-radius: 1rem;
		appearance: none;
		cursor: pointer;
	}
	[role='switch']::after {
		content: '';
		position: absolute;
		inset: 3px auto 3px 3px;
		aspect-ratio: 1;
		border-radius: 50%;
		background: var(--fg);
		transition: translate 0.15s;
	}
	[role='switch']:checked {
		background: var(--magenta);
	}
	[role='switch']:checked::after {
		background: var(--ink);
		translate: 1.5rem;
	}
	dialog p {
		margin-top: 0.6rem;
	}
	@media (prefers-reduced-motion: reduce) {
		[role='switch']::after {
			transition: none;
		}
	}
</style>
