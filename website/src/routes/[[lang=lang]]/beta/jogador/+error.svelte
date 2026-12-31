<script lang="ts">
	import { page } from '$app/state';
	import type { Locale } from '@girae/i18n';
	import { localized, type SiteTexts } from '#lib/i18n.ts';
	import Header from '#lib/landing/Header.svelte';
	import '#lib/landing/play/play.css';

	const site = $derived(page.data.site as SiteTexts);
</script>

<svelte:head><title>Giraê</title><meta name="robots" content="noindex" /></svelte:head>
<div class="app">
	<Header links={[]} />
	<main>
		<h1 class="title">{page.status === 404 ? site.player.none : site.player.failed}</h1>
		<a class="btn pink" href={localized('/beta/ranking', page.data.locale as Locale)}>{site.ranking.title}</a>
	</main>
</div>

<style>
	main {
		padding: 4rem var(--gut);
	}
	h1 {
		margin-bottom: 1.5rem;
	}
</style>
