<script lang="ts">
	import { page } from '$app/state';
	import type { Locale } from '@girae/i18n';
	import { HTML_LANG, type SiteTexts } from '#lib/i18n.ts';
	import type { Ban } from '#lib/server/player/page.ts';

	let { ban, leave, problem }: { ban?: Ban | null; leave: () => void; problem: string } = $props();
	const locale = $derived(page.data.locale as Locale);
	const t = $derived((page.data.site as SiteTexts).draw.banned);
	const EMAIL = 'hello@girae.io';
	const since = $derived(ban?.since?.toLocaleDateString(HTML_LANG[locale], { dateStyle: 'long', timeZone: 'America/Sao_Paulo' }));
</script>

<section>
	<h1 class="title">{t.title}</h1>
	{#if ban?.reason || since}
		<dl>
			{#if ban?.reason}<dt>{t.reason}</dt><dd>{ban.reason}</dd>{/if}
			{#if since}<dt>{t.since}</dt><dd>{since}</dd>{/if}
		</dl>
	{/if}
	<p>{t.about}</p>
	<p>{t.mistake} <a href="mailto:{EMAIL}">{EMAIL}</a>.</p>
	<button class="btn" onclick={leave}>{t.signOut}</button>
	<p role="alert">{problem}</p>
</section>

<style>
	section {
		min-height: calc(100svh - var(--bar));
		padding: clamp(2rem, 5vw, 4rem) var(--gut);
		background: var(--yellow);
		color: var(--ink);
	}
	.title {
		margin-bottom: clamp(1.3rem, 3vw, 2rem);
		font-size: clamp(2.7rem, 7.2vw, 6.4rem);
		line-height: 0.98;
	}
	dl {
		max-width: 36rem;
		margin: 0 0 1.6rem;
	}
	dt {
		font-weight: 600;
		font-size: 1.0625rem;
	}
	dd {
		margin: 0 0 1rem;
		font-weight: 800;
		font-size: 1.4rem;
		line-height: 1.35;
		overflow-wrap: anywhere;
		white-space: pre-line;
	}
	p {
		max-width: 34rem;
		margin: 0 0 1rem;
		font-weight: 600;
		font-size: 1.2rem;
		line-height: 1.4;
	}
	.btn {
		margin: 0.8rem 0 1rem;
	}
</style>
