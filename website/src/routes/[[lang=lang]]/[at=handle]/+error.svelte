<script lang="ts">
	import { page } from '$app/state';
	import type { Locale } from '@girae/i18n';
	import { localized, type SiteTexts } from '#lib/i18n.ts';
	import Header from '#lib/landing/Header.svelte';
	import '#lib/landing/play/play.css';

	const t = $derived((page.data.site as SiteTexts).profile.public);
</script>

<svelte:head><title>Giraê</title><meta name="robots" content="noindex" /></svelte:head>
<div class="app">
	<Header links={[]} />
	<main>
		<h1>{t.none}</h1>
		<a class="link" href={localized('/', page.data.locale as Locale)}>{t.home}</a>
	</main>
</div>

<style>
	main {
		padding: 4rem var(--gut) 6rem;
	}
	h1 {
		margin-bottom: 1rem;
		font-size: clamp(2rem, 4vw, 3rem);
	}
</style>
