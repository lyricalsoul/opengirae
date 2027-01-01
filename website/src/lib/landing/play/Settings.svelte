<script lang="ts">
	import { page } from '$app/state';
	import { CHAT_FROM, type ChatFrom } from '@girae/database/chatRules';
	import { cleanHandle, HANDLE_LENGTH } from '@girae/database/handleRules';
	import { fill, LOCALES, type Locale } from '@girae/i18n';
	import { HTML_LANG, localized, type SiteTexts } from '#lib/i18n.ts';
	import type { SettingsPage } from '#lib/server/player/profile.ts';
	import { telegramTrpc } from '#lib/trpc/telegramClient.ts';
	import Lights from '../Lights.svelte';
	import { changes, signOut } from './act.svelte';

	let { shown }: { shown: SettingsPage } = $props();
	const locale = $derived(page.data.locale as Locale);
	const site = $derived(page.data.site as SiteTexts);
	const t = $derived(site.profile.settings);
	const LANGUAGES: Record<Locale, string> = { pt: 'Português', en: 'English' };
	const signsInWith = $derived(new Intl.ListFormat(HTML_LANG[locale]).format(shown.platforms.map((p) => t.platforms[p])));

	const act = changes(() => site.profile.failed);
	const { chat, inventory, notices } = telegramTrpc.telegram;
	const setVisible = (visible: boolean) => act.run(async () => void (await inventory.saveSettings.mutate({ isPrivate: !visible })));
	const setMessages = (messages: boolean) => act.run(async () => void (await inventory.saveSettings.mutate({ messages })));
	const setChatFrom = (from: ChatFrom) => act.run(async () => void (await chat.setFrom.mutate({ from })));
	const setAlert = (drawsFull: boolean) => act.run(async () => void (await notices.setAlerts.mutate({ drawsFull })));
	const setLanguage = (language: Locale) => act.run(async () => {
		await inventory.saveSettings.mutate({ language });
		location.assign(`${page.url.pathname}?lang=${language}`);
	});

	// svelte-ignore state_referenced_locally
	let typed = $state(shown.handle ?? '');
	const address = $derived(`${page.url.host}/@${shown.handle}`);
	const saveHandle = (e: SubmitEvent) => {
		e.preventDefault();
		void act.run(async () => {
			const result = await inventory.saveHandle.mutate({ handle: typed });
			if (result.ok) return void (typed = cleanHandle(typed));
			return result.reason === 'too_soon' ? fill(t.handleProblems.too_soon, { date: new Date(result.until).toLocaleDateString(HTML_LANG[locale]) }) : t.handleProblems[result.reason];
		});
	};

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
	<form class="group" onsubmit={saveHandle}>
		<h2><label for="handle">{t.handle}</label></h2>
		<div class="handle">
			<span aria-hidden="true">@</span>
			<input id="handle" bind:value={typed} required maxlength={HANDLE_LENGTH.max + 1} autocomplete="off" autocapitalize="none" spellcheck="false" aria-describedby="handle-about" />
			<button class="btn" disabled={act.busy || cleanHandle(typed) === (shown.handle ?? '')}>{t.handleSave}</button>
		</div>
		<small id="handle-about">
			{#if shown.handle && !shown.isPrivate}{t.handleSaved} <a href={localized(`/@${shown.handle}`, locale)}>{address}</a>.{' '}{/if}{t.handleAbout}
		</small>
	</form>
	<div class="group">
		<h2>{t.privacy}</h2>
		<label>{t.visible}<input type="checkbox" role="switch" checked={!shown.isPrivate} disabled={act.busy} onchange={(e) => setVisible(e.currentTarget.checked)} /></label>
		<label>{t.messages}<input type="checkbox" role="switch" checked={shown.messages} disabled={act.busy} onchange={(e) => setMessages(e.currentTarget.checked)} /></label>
		{#if page.data.chats !== null}
			<label>{t.chatFrom}
				<select value={shown.chatFrom} disabled={act.busy} onchange={(e) => setChatFrom(e.currentTarget.value as ChatFrom)}>
					{#each CHAT_FROM as who (who)}<option value={who}>{t.chatFromWho[who]}</option>{/each}
				</select>
			</label>
		{/if}
		<a href={localized('/beta/perfil/configuracoes/bloqueados', locale)}>{t.blocked}
			<b>{shown.blocked.toLocaleString(HTML_LANG[locale])}<svg width="12" height="20" viewBox="0 0 12 20" fill="none" stroke="currentColor" stroke-width="3.5" aria-hidden="true"><path d="M2 2l8 8-8 8" /></svg></b>
		</a>
	</div>
	<div class="group">
		<h2>{t.siteAndBot}</h2>
		<label>{t.drawsFull}<input type="checkbox" role="switch" checked={shown.drawsFull} disabled={act.busy} onchange={(e) => setAlert(e.currentTarget.checked)} /></label>
		<p class="looks">{t.looks}<Lights /></p>
		<label>{t.language}
			<select value={locale} disabled={act.busy} onchange={(e) => setLanguage(e.currentTarget.value as Locale)}>
				{#each LOCALES as l (l)}<option value={l} lang={HTML_LANG[l]}>{LANGUAGES[l]}</option>{/each}
			</select>
		</label>
	</div>
	<div class="group">
		<h2>{t.account}</h2>
		<a href={localized('/beta/foto', locale)}>{t.photo}
			<svg width="12" height="20" viewBox="0 0 12 20" fill="none" stroke="currentColor" stroke-width="3.5" aria-hidden="true"><path d="M2 2l8 8-8 8" /></svg>
		</a>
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
	.group > a {
		text-decoration: none;
	}
	.group > a:hover {
		text-decoration: underline;
	}
	.group b {
		display: flex;
		align-items: center;
		gap: 0.7rem;
		font-weight: 800;
	}
	.group > :is(label, p, a) {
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
	.looks > :global(button) {
		min-height: 2.75rem;
		font-weight: 700;
		text-decoration: underline;
		text-underline-offset: 0.2em;
	}
	.group select {
		width: auto;
		margin: 0;
	}
	.group h2 label {
		margin: 0;
		font-weight: inherit;
	}
	.handle {
		display: flex;
		align-items: center;
		gap: 0.6rem;
		margin-bottom: 0.7rem;
		font-weight: 800;
		font-size: 1.35rem;
	}
	.handle input {
		flex: 1;
		min-width: 0;
		margin: 0;
	}
	.handle .btn {
		flex: none;
	}
	small {
		font-weight: 600;
		font-size: 1rem;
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
