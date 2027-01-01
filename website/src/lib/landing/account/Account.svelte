<script lang="ts">
	import { onMount, tick } from 'svelte';
	import { page } from '$app/state';
	import type { Locale } from '@girae/i18n';
	import { fill, plural } from '@girae/i18n';
	import { CODE_LENGTH, CODE_MINUTES, CODE_WAIT_SECONDS, MAX_WEB_NAME, cleanWebName, normalizeEmail } from '@girae/database/webAccountRules';
	import { DRAWS_PER_HOUR, PHOTO, STARTING_DRAWS } from '@girae/database/constants';
	import { cleanHandle, handleProblem } from '@girae/database/handleRules';
	import { localized, type SiteTexts } from '#lib/i18n.ts';
	import button from '../art/btn.svg?url';
	import Card from '../Card.svelte';
	import Header from '../Header.svelte';
	import Lettering from '../Lettering.svelte';
	import { telegramTrpc } from '#lib/trpc/telegramClient.ts';
	import { signOut } from '../play/act.svelte';
	import { keyOf } from '../play/keys';
	import Face from '../play/Face.svelte';
	import Handle from './Handle.svelte';
	import Photo, { open as openPhoto, type Picked } from './Photo.svelte';
	import { ask, sendPhoto, type Answer, type FirstCard, type Me } from './api';

	type Step = 'loading' | 'card' | 'email' | 'code' | 'age' | 'name' | 'handle' | 'photo' | 'ready' | 'pending' | 'rejected' | 'closed';
	type ErrorName = keyof SiteTexts['account']['errors'];

	// `player`: someone who already plays and has no @, for only that step
	// `me`: someone who wants another photo, for only that one
	// `asking`: someone from the bot, here for the first time
	let { isNew = false, open = false, providers = [], player, me, asking = false }: { asking?: boolean; isNew?: boolean; open?: boolean; providers?: string[]; player?: { card?: FirstCard }; me?: Me } = $props();

	// what there is to get, until there is a card to show
	const SAMPLE = [13658, 14719, 13568];
	const BOT = 'https://t.me/giraebot';
	const CONTACT = 'hello@girae.io';
	const NAMES: Record<string, string> = { telegram: 'Telegram', discord: 'Discord' };
	const locale = $derived(page.data.locale as Locale);
	const site = $derived(page.data.site as SiteTexts);
	const t = $derived(site.account);
	const rarities = $derived(site.landing.machine.rarities as Record<string, string>);

	// svelte-ignore state_referenced_locally
	let step = $state<Step>(asking ? 'age' : player ? 'handle' : me ? 'photo' : 'loading');
	let busy = $state(false);
	let problem = $state('');
	let said = $state('');
	// svelte-ignore state_referenced_locally
	let card = $state<FirstCard | undefined>(player?.card);
	let limited = $state(false);
	let email = $state('');
	let code = $state('');
	let name = $state('');
	let adult = $state(false);
	let handle = $state('');
	let found = $state<{ handle: string; others?: string[] }>();
	// when another code can be asked for
	let waitUntil = $state(0);
	let now = $state(0);
	let form = $state<HTMLElement>();
	// svelte-ignore state_referenced_locally
	let who = $state(me);
	let files = $state<HTMLInputElement>();
	let photo = $state<Picked>();
	let zoom = $state(1);
	let cropper = $state<Photo>();

	const left = $derived(Math.max(0, Math.ceil((waitUntil - now) / 1000)));
	const heading = $derived(
		step === 'code' ? t.check.heading : step === 'age' ? t.age.heading : step === 'name' ? t.name.heading : step === 'handle' ? t.handle.heading : step === 'photo' ? t.photo.heading : step === 'ready' ? t.ready.heading : step === 'pending' ? t.pending.heading : step === 'rejected' ? t.rejected.heading : isNew ? t.create.heading : t.enter.heading
	);

	const explain = (state: string) =>
		state === 'bad_handle' ? site.profile.settings.handleProblems[handleProblem(cleanHandle(handle)) ?? 'letters']
		: fill(t.errors[(state in t.errors ? state : 'failed') as ErrorName], { digits: CODE_LENGTH, max: MAX_WEB_NAME, mb: PHOTO.maxMb, side: PHOTO.minSide, count: PHOTO.perDay, provider: '' });

	async function go(next: Step) {
		step = next;
		problem = '';
		said = '';
		await tick();
		form?.querySelector<HTMLElement>('input')?.focus();
	}

	// answers that mean another screen, whichever one they came from
	async function follow(answer: Answer): Promise<boolean> {
		if (answer.state === 'in' && answer.card) {
			card = answer.card;
			who = answer.me;
			await go('photo');
			return true;
		}
		if (answer.state === 'in') {
			// a new page, so the server reads the session it was just given
			location.assign(localized('/beta/girar', locale));
			return true;
		}
		if (answer.state === 'pending' || answer.state === 'rejected') {
			// signing in only says which of the two it is
			const full = answer.email ? answer : await ask('status');
			if (full.state === 'in') return follow(full);
			if (full.state === 'pending' || full.state === 'rejected') {
				card = full.card;
				email = full.email ?? email;
				handle = full.handle ?? '';
			}
			await go(answer.state);
			return true;
		}
		if (answer.state === 'closed') {
			await go('closed');
			return true;
		}
		return false;
	}

	onMount(() => {
		if (player || me || asking) return;
		void (async () => {
			if (await follow(await ask('status'))) return;
			if (isNew && !open) return go('closed');
			step = isNew ? 'card' : 'email';
			const { searchParams } = page.url;
			const login = searchParams.get('login');
			if (login) problem = fill(login === 'never_played' ? t.errors.never_played : login === 'cancelled' ? t.errors.cancelled : t.errors.provider, { provider: NAMES[searchParams.get('with') ?? ''] ?? '' });
		})();
		const clock = setInterval(() => (now = Date.now()), 500);
		return () => clearInterval(clock);
	});

	// one at a time: a second tap while the first is on its way does nothing
	async function run(what: () => Promise<void>) {
		if (busy) return;
		busy = true;
		problem = '';
		said = '';
		try {
			await what();
		} finally {
			busy = false;
		}
	}

	const draw = () => run(async () => {
		const answer = await ask('card');
		if (answer.state === 'drawn') card = answer.card;
		else if (answer.state === 'limit' || answer.state === 'none') limited = true;
		else if (!(await follow(answer))) problem = explain(answer.state);
	});

	async function send(): Promise<boolean> {
		const wanted = normalizeEmail(email);
		if (!wanted) {
			problem = explain('bad_email');
			return false;
		}
		if (isNew && !adult) {
			problem = explain('too_young');
			return false;
		}
		email = wanted;
		const answer = await ask('code', { email: wanted, language: locale });
		// `wait` came from a code that is already in the inbox, but maybe for another browser, so it's still a refusal
		if (answer.state === 'sent') {
			now = Date.now();
			waitUntil = now + CODE_WAIT_SECONDS * 1000;
			return true;
		}
		if (!(await follow(answer))) problem = explain(answer.state);
		return false;
	}

	const sendFirst = () => run(async () => {
		if (await send()) {
			code = '';
			await go('code');
		}
	});
	const sendAgain = () => run(async () => {
		if (await send()) {
			code = '';
			said = t.sentAgain;
		}
	});

	const check = () => run(async () => {
		const typed = code.replace(/\s/g, '');
		if (!new RegExp(`^\\d{${CODE_LENGTH}}$`).test(typed)) {
			problem = explain('bad_code');
			return;
		}
		const answer = await ask('verify', { code: typed });
		if (answer.state === 'new') return go('name');
		if (answer.state === 'wrong') {
			problem = answer.left > 0 ? fill(plural(locale, t.wrong, answer.left), { count: answer.left }) : explain('gone');
			return;
		}
		if (!(await follow(answer))) problem = explain(answer.state);
	});

	const confirmAge = () => run(async () => {
		if (!adult) problem = explain('not_adult');
		else if (await telegramTrpc.telegram.inventory.confirmAdult.mutate({ adult }).then(() => true, () => false)) location.assign(localized('/beta/girar', locale));
		else problem = explain('failed');
	});
	const signOutHere = () => run(async () => {
		if (!(await signOut(localized('/beta/entrar', locale)))) problem = site.draw.signOutFailed;
	});

	const named = () => run(async () => {
		if (!cleanWebName(name)) problem = explain('bad_name');
		// someone who came to sign in only learns here that this makes an account
		else if (!adult) problem = explain('too_young');
		else await go('handle');
	});

	async function look(wanted: string) {
		if (player) return telegramTrpc.telegram.inventory.checkHandle.query({ handle: wanted }).then((others) => ({ handle: wanted, others }), () => undefined);
		const answer = await ask('handle', { handle: wanted });
		if (answer.state === 'free') return { handle: wanted };
		if (answer.state === 'taken') return { handle: wanted, others: answer.others };
	}

	const pick = () => run(async () => {
		const wanted = cleanHandle(handle);
		if (handleProblem(wanted)) {
			problem = explain('bad_handle');
			return;
		}
		const result = await telegramTrpc.telegram.inventory.saveHandle.mutate({ handle: wanted }).catch(() => undefined);
		if (result?.ok) return location.assign(localized('/beta/girar', locale));
		if (result?.reason === 'taken') found = await look(wanted);
		else problem = result?.reason === 'too_soon' ? fill(site.profile.settings.handleProblems.too_soon, { date: new Date(result.until).toLocaleDateString(locale) }) : explain(result ? 'bad_handle' : 'failed');
	});

	const finish = () => run(async () => {
		const clean = cleanWebName(name);
		const wanted = cleanHandle(handle);
		if (!clean || handleProblem(wanted)) {
			problem = explain(clean ? 'bad_handle' : 'bad_name');
			return;
		}
		const answer = await ask('signup', { name: clean, handle: wanted, adult, language: locale });
		if (answer.state === 'taken') {
			found = { handle: wanted, others: answer.others };
			return;
		}
		if (await follow(answer)) return;
		// the code was spent or expired, so the way on is another one
		if (answer.state === 'unverified' || answer.state === 'exists') await go('email');
		problem = explain(answer.state);
	});

	const pickPhoto = (e: Event & { currentTarget: HTMLInputElement }) => {
		const file = e.currentTarget.files?.[0];
		// or picking the same one again would say nothing
		e.currentTarget.value = '';
		if (!file) return;
		void run(async () => {
			const opened = await openPhoto(file);
			if (typeof opened === 'string') {
				problem = explain(opened);
				return;
			}
			if (photo) URL.revokeObjectURL(photo.src);
			photo = opened;
			zoom = 1;
		});
	};
	const usePhoto = () => run(async () => {
		const blob = await cropper?.cut();
		const answer = blob ? await sendPhoto(blob) : 'failed';
		if (answer !== 'saved') problem = explain(answer === 'limit' ? 'photo_limit' : 'failed');
		else if (me) location.assign(localized('/beta/perfil', locale));
		else await go('ready');
	});

	const leave = () => run(async () => {
		const answer = await ask('leave');
		// saying they left when the cookie is still there would be worse on someone else's computer
		if (answer.state !== 'signed_out') {
			problem = explain(answer.state);
			return;
		}
		card = undefined;
		email = code = name = handle = '';
		await go('email');
	});

	const submit = (what: () => void) => (e: SubmitEvent) => {
		e.preventDefault();
		what();
	};
</script>

{#snippet cta(label: string, onclick?: () => void)}
	<button class="cta" type={onclick ? 'button' : 'submit'} {onclick} disabled={busy}><img src={button} alt="" /><span>{label}</span></button>
{/snippet}

{#snippet alert()}
	<p id="problem" class="problem" role="alert">{problem}</p>
{/snippet}

{#snippet age()}
	<label class="age"><input type="checkbox" bind:checked={adult} onchange={() => (problem = '')} />{t.adult}</label>
{/snippet}

{#snippet bots(text: string)}
	{#if providers.length}
		<hr />
		<p>{text}</p>
		<div class="row">
			<!-- a full page load: the server answers with the provider's address -->
			{#each providers as provider (provider)}<a class="box" href="/api/player/{provider}/start?beta={locale}" data-sveltekit-reload>{NAMES[provider]}</a>{/each}
		</div>
	{/if}
{/snippet}

<div class="field1">
	<Header links={[]} lights={false} />
	<main class={{ picking: step === 'photo' }}>
		<div bind:this={form}>
			<h1><Lettering text={heading} /></h1>

			{#if step === 'card'}
				<p aria-live="polite">{card ? fill(t.drawn, { name: card.name }) : limited ? t.drawLimit : t.drawFirst}</p>
				<div class="actions">
					{#if card || limited}{@render cta(limited ? t.next : t.keep, () => go('email'))}{:else}{@render cta(t.draw, draw)}{/if}
					<a class="link" href={localized('/beta/entrar', locale)} data-sveltekit-reload>{t.haveAccount}</a>
				</div>
				{@render alert()}
			{:else if step === 'email'}
				{#if isNew}<p>{t.reviewed}</p>{/if}
				<form onsubmit={submit(sendFirst)} novalidate>
					<label>{t.email}<input type="email" autocomplete="email" inputmode="email" maxlength="254" bind:value={email} aria-invalid={!!problem} aria-describedby="problem" /></label>
					{#if isNew}{@render age()}{/if}
					{@render alert()}
					<p class="notice">{t.notice} <a href={localized('/privacy', locale)} data-sveltekit-reload>{t.noticeLink}</a></p>
					{@render cta(t.getCode)}
				</form>
				{@render bots(isNew ? t.alreadyPlay : t.orWith)}
				{#if !isNew && open}<a class="link" href={localized('/beta/criar', locale)} data-sveltekit-reload>{t.newHere}</a>{/if}
			{:else if step === 'code'}
				<p>{fill(t.sentTo, { email, minutes: CODE_MINUTES })}</p>
				<form onsubmit={submit(check)} novalidate>
					<label>{t.code}<input class="code" inputmode="numeric" autocomplete="one-time-code" maxlength={CODE_LENGTH + 2} bind:value={code} aria-invalid={!!problem} aria-describedby="problem" /></label>
					{@render alert()}
					{@render cta(t.next)}
				</form>
				<div class="actions">
					<button class="link" disabled={busy || left > 0} onclick={sendAgain}>{left > 0 ? fill(t.againIn, { seconds: left }) : t.again}</button>
					<button class="link" disabled={busy} onclick={() => go('email')}>{t.otherEmail}</button>
				</div>
				<p role="status">{said}</p>
			{:else if step === 'age'}
				<p>{t.ageAbout}</p>
				<form onsubmit={submit(confirmAge)} novalidate>
					{@render age()}
					{@render alert()}
					<div class="row">
						{@render cta(t.next)}
						<button type="button" class="link" disabled={busy} onclick={signOutHere}>{t.leave}</button>
					</div>
				</form>
			{:else if step === 'name'}
				<form onsubmit={submit(named)} novalidate>
					<label>{t.yourName}<input autocomplete="nickname" maxlength="60" bind:value={name} aria-invalid={!!problem} aria-describedby="problem" /></label>
					{#if !isNew}{@render age()}{/if}
					{@render alert()}
					{@render cta(t.next)}
				</form>
			{:else if step === 'handle'}
				<p>{t.handleAbout}</p>
				<form onsubmit={submit(player ? pick : finish)} oninput={() => (problem = '')} novalidate>
					<Handle bind:value={handle} bind:found {problem} {look} />
					<div class="row">
						{@render cta(player ? t.useHandle : t.finish)}
						{#if player}<a class="link" href={localized('/beta/girar', locale)}>{t.later}</a>{/if}
					</div>
				</form>
			{:else if step === 'photo'}
				{#if !me && !photo && who?.face}<p>{t.photoFirst}</p>{/if}
				<div class="controls">
					{#if photo}
						<label>{t.photoZoom}<input class="zoom" type="range" min="1" max="4" step="0.01" bind:value={zoom} /></label>
						<p class="notice">{t.photoDrag}</p>
					{/if}
					{@render alert()}
					<div class="row">
						{#if photo}
							{@render cta(t.photoUse, usePhoto)}
							<button class="link" disabled={busy} onclick={() => files?.click()}>{t.photoOther}</button>
						{:else}
							{@render cta(t.photoSend, () => files?.click())}
							{#if me}<a class="link" href={localized('/beta/perfil/configuracoes', locale)}>{t.later}</a>{:else}<button class="link" disabled={busy} onclick={() => go('ready')}>{t.later}</button>{/if}
						{/if}
					</div>
					{#if !photo}<p class="notice">{fill(t.photoTypes, { mb: PHOTO.maxMb })}</p>{/if}
					<input bind:this={files} type="file" accept="image/jpeg,image/png,image/webp" hidden onchange={pickPhoto} />
				</div>
			{:else if step === 'ready' && card}
				<p>{fill(t.readyAbout, { name: card.name, draws: STARTING_DRAWS, perHour: DRAWS_PER_HOUR })}</p>
				<div class="actions">
					{@render cta(t.draw, () => location.assign(localized('/beta/girar', locale)))}
					<a class="link" href={localized(`/beta/card/${keyOf('cards', card.id)}`, locale)} data-sveltekit-reload>{t.seeCard}</a>
				</div>
			{:else if step === 'pending'}
				<p>{fill(t.waiting, { email })}</p>
				{#if handle}<p class="kept">{fill(t.handleKept, { handle })}</p>{/if}
				<button class="link" disabled={busy} onclick={leave}>{t.leave}</button>
				{@render alert()}
			{:else if step === 'rejected'}
				<p>{fill(t.refused, { contact: CONTACT })}</p>
				<button class="link" disabled={busy} onclick={leave}>{t.otherAccount}</button>
				{@render alert()}
			{:else if step === 'closed'}
				<p>{t.closed}</p>
				<div class="actions">
					<a class="box" href={BOT}>{t.playBot}</a>
					<a class="link" href={localized('/beta/entrar', locale)} data-sveltekit-reload>{t.haveAccount}</a>
				</div>
			{/if}

		</div>

		{#if step === 'photo'}
			<div class={['photo', { cutting: photo }]}>
				{#if photo}
					{#key photo}<Photo bind:this={cropper} {photo} {zoom} label={t.photoMove} />{/key}
				{:else if who}
					<Face name={who.name} face={who.face} />
					<b>{who.name}</b>
					{#if who.handle}<span>@{who.handle}</span>{/if}
				{/if}
			</div>
		{:else if step === 'handle'}
			<figure>
				<Card id={card?.id ?? SAMPLE[1]!} src={card?.imageUrl ?? undefined} name={card?.name} />
				<figcaption class="address"><b>girae.io/<wbr />@{cleanHandle(handle)}</b>{t.address}</figcaption>
			</figure>
		{:else if card?.imageUrl && step !== 'closed'}
			<figure class={{ landed: step === 'card' }}>
				<Card id={card.id} src={card.imageUrl} name={card.name} />
				<figcaption><b>{step === 'pending' ? t.kept : card.name}</b><span>{step === 'pending' ? card.name : step === 'ready' ? t.yours : (rarities[card.rarity] ?? card.rarity)}</span></figcaption>
			</figure>
		{:else if step !== 'pending' && step !== 'rejected'}
			<div class="sample" aria-hidden="true">{#each SAMPLE as id (id)}<Card {id} />{/each}</div>
		{/if}
	</main>
</div>

<style>
	/* the field keeps its colors with the lights off, so its own text and inputs do too */
	.field1 {
		--bg: #fff;
		--fg: #120e16;
		--sticker: none;
		min-height: 100svh;
		background: var(--yellow);
		color: var(--ink);
		color-scheme: light;
	}
	main {
		display: grid;
		grid-template-columns: minmax(0, 30rem) minmax(0, 1fr);
		gap: 2rem 6vw;
		align-items: center;
		min-height: 100svh;
		padding: 7rem max(clamp(1.25rem, 4vw, 4rem), calc(50vw - 36rem)) 4rem;
	}
	h1 {
		width: min(100%, 27rem);
		margin-bottom: 0.75rem;
	}
	form {
		display: grid;
		gap: 1.1rem;
		justify-items: start;
		margin: 1.5rem 0 1.25rem;
	}
	label {
		width: 100%;
		font-weight: 700;
		font-size: 1rem;
	}
	input {
		display: block;
		width: 100%;
		margin-top: 0.4rem;
		padding: 0.6rem 0.8rem;
		border: 3px solid var(--fg);
		border-radius: 0.5rem;
		background: var(--bg);
		color: var(--fg);
		font: inherit;
		font-size: 1.1875rem;
	}
	input[hidden] {
		display: none;
	}
	.age {
		display: flex;
		align-items: center;
		gap: 0.6rem;
		min-height: 2.75rem;
	}
	.age input {
		width: 1.5rem;
		height: 1.5rem;
		margin: 0;
		accent-color: var(--ink);
	}
	.controls {
		margin-top: 1.25rem;
	}
	.controls .problem {
		margin-top: 0.75rem;
	}
	.zoom {
		padding: 0;
		border: 0;
		min-height: 2.75rem;
		background: none;
		accent-color: var(--ink);
	}
	/* everything on this screen is dark on yellow */
	.photo {
		--face: 15rem;
		--fg: var(--ink);
		display: grid;
		justify-items: center;
		justify-self: center;
		max-width: 100%;
		font-weight: 800;
		overflow-wrap: anywhere;
	}
	.photo.cutting {
		width: min(100%, 21rem);
	}
	.photo b {
		max-width: 21rem;
		margin-top: 0.75rem;
		font-weight: 900;
		font-size: 2.25rem;
		letter-spacing: -0.03em;
		line-height: 1.1;
		text-align: center;
	}
	.kept {
		margin-top: 0.75rem;
		font-weight: 800;
		overflow-wrap: anywhere;
	}
	figcaption span {
		display: inline-block;
	}
	figcaption span::first-letter {
		text-transform: uppercase;
	}
	.address {
		max-width: 20rem;
	}
	.address b {
		overflow-wrap: anywhere;
	}
	.code {
		font-weight: 900;
		font-size: 2.1rem;
		letter-spacing: 0.4em;
		font-variant-numeric: tabular-nums;
	}
	.notice {
		font-size: 1rem;
	}
	.cta:disabled {
		opacity: 0.5;
		cursor: default;
	}
	.actions,
	.row {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.75rem 1.5rem;
	}
	.actions {
		margin-top: 1.25rem;
	}
	.row {
		margin: 0.9rem 0 0.75rem;
	}
	.link {
		display: inline-flex;
		align-items: center;
		min-height: 2.75rem;
		font-weight: 700;
		text-decoration: underline;
		text-underline-offset: 0.2em;
	}
	.link:disabled {
		opacity: 0.65;
		cursor: default;
		text-decoration: none;
	}
	.box {
		display: inline-flex;
		align-items: center;
		min-height: 2.9rem;
		padding: 0 1.25rem;
		border-radius: 0.5rem;
		background: var(--ink);
		color: #fff;
		font-weight: 800;
		text-decoration: none;
	}
	.box:hover {
		text-decoration: underline;
	}
	hr {
		margin: 0.5rem 0 1.25rem;
		border: 0;
		border-top: 3px solid var(--ink);
	}
	.problem {
		font-weight: 800;
		color: #8f0040;
	}
	.problem:empty {
		display: none;
	}
	:global(.field1 :focus-visible) {
		outline-color: var(--magenta);
	}
	figure {
		position: relative;
		width: min(100%, 21rem);
		justify-self: center;
		rotate: 5deg;
	}
	figcaption {
		position: absolute;
		left: -14%;
		bottom: 5%;
		width: max-content;
		max-width: 17rem;
		padding: 0.5rem 0.9rem 0.6rem;
		background: #fff;
		line-height: 1.2;
		rotate: -8deg;
	}
	figcaption b {
		display: block;
		font-weight: 900;
		font-size: 1.5rem;
		letter-spacing: -0.02em;
	}
	.sample {
		display: grid;
		place-items: center;
	}
	.sample > :global(*) {
		grid-area: 1 / 1;
		width: min(62%, 17rem);
	}
	.sample > :global(:nth-child(1)) {
		translate: -42% 4%;
		rotate: -13deg;
	}
	.sample > :global(:nth-child(2)) {
		translate: 40% 6%;
		rotate: 11deg;
	}
	.sample > :global(:nth-child(3)) {
		translate: 0 -6%;
		rotate: -2deg;
	}
	.landed {
		animation: land 0.45s cubic-bezier(0.2, 1.3, 0.4, 1);
	}
	@keyframes land {
		from {
			transform: translate(-60%, 30%) rotate(-24deg) scale(0.25);
		}
	}
	@media (max-width: 820px) {
		main {
			grid-template-columns: minmax(0, 1fr);
			align-content: start;
			gap: 1.25rem;
			padding: 6rem 1.25rem 2.5rem;
		}
		h1 {
			width: 78%;
		}
		/* the photo goes between the title and the buttons */
		.picking > div:first-child {
			display: contents;
		}
		.picking .controls {
			order: 1;
			margin: 0;
		}
		.photo {
			--face: 11rem;
			justify-self: start;
			justify-items: start;
		}
		.photo.cutting {
			justify-self: center;
		}
		.photo b {
			font-size: 1.6rem;
			text-align: start;
		}
		.sample {
			display: none;
		}
		figure {
			order: -1;
			width: 9.5rem;
			justify-self: start;
			margin-left: 1rem;
		}
		figcaption {
			left: 62%;
			bottom: 12%;
		}
		figcaption b {
			font-size: 1.2rem;
		}
		.address {
			max-width: calc(100vw - 9.25rem);
			font-size: 1rem;
		}
		.address b {
			font-size: 1.05rem;
		}
	}
	@media (prefers-reduced-motion: reduce) {
		.landed {
			animation: none;
		}
	}
</style>
