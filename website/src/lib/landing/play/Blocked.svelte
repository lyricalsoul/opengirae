<script lang="ts">
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { fill, type Locale } from '@girae/i18n';
	import { HTML_LANG, localized, type SiteTexts } from '#lib/i18n.ts';
	import type { BlockedPage } from '#lib/server/player/profile.ts';
	import { telegramTrpc } from '#lib/trpc/telegramClient.ts';
	import { changes } from './act.svelte';
	import Pages from './Pages.svelte';

	let { shown }: { shown: BlockedPage } = $props();
	const locale = $derived(page.data.locale as Locale);
	const site = $derived(page.data.site as SiteTexts);
	const t = $derived(site.profile.settings);
	const act = changes(() => site.profile.failed);
	const unblock = (id: number) => act.run(() => telegramTrpc.telegram.players.unblock.mutate({ id }));

	const ZONE = { timeZone: 'America/Sao_Paulo' };
	const dayOf = (at: Date) => at.toLocaleDateString('en-CA', ZONE);
	const when = (at: Date) => {
		const today = dayOf(new Date());
		const ago = Math.round((Date.parse(today) - Date.parse(dayOf(at))) / 86_400_000);
		if (ago < 2) return new Intl.RelativeTimeFormat(HTML_LANG[locale], { numeric: 'auto' }).format(-Math.max(0, ago), 'day');
		return at.toLocaleDateString(HTML_LANG[locale], { day: 'numeric', month: 'long', year: dayOf(at).slice(0, 4) === today.slice(0, 4) ? undefined : 'numeric', ...ZONE });
	};

	let timer: ReturnType<typeof setTimeout> | undefined;
	function search(text: string, wait = 0) {
		clearTimeout(timer);
		const q = text.trim();
		timer = setTimeout(() => {
			if (q !== shown.query) void goto(q ? `?${new URLSearchParams({ q })}` : page.url.pathname, { reset: false, replaceState: true });
		}, wait);
	}
</script>

<section>
	<a class="link" href={localized('/beta/perfil/configuracoes', locale)}>{t.back}</a>
	<h1 class="title">{t.blocked}</h1>
	<p role="status">{act.said}</p>
	{#if shown.rows.length || shown.query}
		<form role="search" onsubmit={(e) => { e.preventDefault(); search(String(new FormData(e.currentTarget).get('q'))); }}>
			<input type="search" name="q" maxlength="100" placeholder={t.findBlocked} aria-label={t.findBlocked} enterkeyhint="search" defaultValue={shown.query} oninput={(e) => search(e.currentTarget.value, 300)} />
		</form>
	{/if}
	<ul>
		{#each shown.rows as { id, name, face, at } (id)}
			<li>
				<span class="face" aria-hidden="true">{[...name.trim()][0]?.toUpperCase()}{#if face}<img src={face} alt="" loading="lazy" onerror={(e) => e.currentTarget.remove()} />{/if}</span>
				<span class="who">{name}<small>{when(at)}</small></span>
				<button class="btn" disabled={act.busy} aria-label={fill(t.unblockOne, { name })} onclick={() => unblock(id)}>{t.unblock}</button>
			</li>
		{:else}
			<li>{shown.query ? t.noneFound : t.noneBlocked}</li>
		{/each}
	</ul>
	<Pages of={shown} />
</section>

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
	p {
		font-weight: 700;
	}
	p:empty {
		display: none;
	}
	input {
		margin: 1rem 0 0.6rem;
		padding: 0.8rem 1rem;
		font-weight: 600;
	}
	ul {
		margin: 0;
		padding: 0;
		list-style: none;
	}
	li {
		display: flex;
		align-items: center;
		gap: 1rem;
		padding: 0.7rem 0;
		font-weight: 600;
	}
	.face {
		position: relative;
		display: grid;
		place-items: center;
		flex: none;
		width: 3.2rem;
		height: 3.2rem;
		overflow: hidden;
		border: 3px solid var(--fg);
		border-radius: 50%;
		background: var(--yellow);
		color: var(--ink);
		font-weight: 900;
	}
	.face img {
		position: absolute;
		inset: 0;
		width: 100%;
		height: 100%;
		object-fit: cover;
	}
	.who {
		flex: 1;
		min-width: 0;
		font-weight: 700;
		font-size: 1.2rem;
		line-height: 1.25;
		overflow-wrap: anywhere;
	}
	small {
		display: block;
		font-weight: 500;
		font-size: 1rem;
	}
	small::first-letter {
		text-transform: uppercase;
	}
	.btn {
		flex: none;
		min-height: 2.75rem;
		padding: 0 1rem;
		font-size: 1.0625rem;
	}
	@media (max-width: 420px) {
		li {
			gap: 0.7rem;
		}
		small {
			font-size: 0.9375rem;
			white-space: nowrap;
		}
		.btn {
			padding: 0 0.7rem;
			font-size: 1rem;
		}
	}
</style>
