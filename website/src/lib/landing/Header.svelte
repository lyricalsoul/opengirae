<script lang="ts">
	import { page } from '$app/state';
	import { HTML_LANG, localized, type SiteTexts } from '#lib/i18n.ts';
	import type { Locale } from '@girae/i18n';
	import Lights from './Lights.svelte';
	import './landing.css';
	import mark from './art/mark.svg?url';

	// phones only have room for the first link. `lights`: false where the page keeps its colors in the dark
	let { links, lights = true }: { links: { href: string; label: string }[]; lights?: boolean } = $props();
	const locale = $derived(page.data.locale as Locale);
	const text = $derived((page.data.site as SiteTexts).header);
	const other = $derived<Locale>(locale === 'pt' ? 'en' : 'pt');
</script>

<header>
	<a href={localized('/', locale)} aria-label="giraê" class="ink"><img src={mark} alt="" width="619" height="301" /></a>
	<nav aria-label={text.nav}>
		{#each links as { href, label }, i (href)}<a {href} class={{ extra: i > 0 }}>{label}</a>{/each}
		<!-- a full page load: the server saves the choice and sends the visitor to the other address -->
		<a href="{page.url.pathname}?lang={other}" lang={HTML_LANG[other]} hreflang={HTML_LANG[other]} data-sveltekit-reload>{text.otherLanguage}</a>
		<Lights shown={lights} />
	</nav>
</header>
