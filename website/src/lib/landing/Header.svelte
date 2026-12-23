<script lang="ts">
	import { onMount } from 'svelte';
	import { page } from '$app/state';
	import { HTML_LANG, localized, type SiteTexts } from '$lib/i18n';
	import type { Locale } from '@girae/i18n';
	import './landing.css';
	import mark from './art/mark.svg?url';

	// runs before the page paints, so a dark visitor never sees a white flash
	const THEME = `<script>{let t;try{t=localStorage.theme}catch{}document.documentElement.dataset.theme=t||(matchMedia('(prefers-color-scheme:dark)').matches?'dark':'light')}<\/script>`;

	// phones only have room for the first link
	let { links }: { links: { href: string; label: string }[] } = $props();
	const locale = $derived(page.data.locale as Locale);
	const text = $derived((page.data.site as SiteTexts).header);
	const other = $derived<Locale>(locale === 'pt' ? 'en' : 'pt');
	let dark = $state<boolean>();

	onMount(() => {
		dark = document.documentElement.dataset.theme === 'dark';
	});

	function switchLight() {
		dark = !dark;
		const theme = dark ? 'dark' : 'light';
		document.documentElement.dataset.theme = theme;
		try {
			localStorage.theme = theme;
		} catch {
			// storage is blocked, so the choice lasts until the page closes
		}
	}
</script>

<svelte:head>{@html THEME}</svelte:head>

<header>
	<a href={localized('/', locale)} aria-label="giraê" class="ink"><img src={mark} alt="" width="619" height="301" /></a>
	<nav aria-label={text.nav}>
		{#each links as { href, label }, i (href)}<a {href} class={{ extra: i > 0 }}>{label}</a>{/each}
		<!-- a full page load: the server saves the choice and sends the visitor to the other address -->
		<a href="{page.url.pathname}?lang={other}" lang={HTML_LANG[other]} hreflang={HTML_LANG[other]} data-sveltekit-reload>{text.otherLanguage}</a>
		<button onclick={switchLight}>{dark === undefined ? '' : dark ? text.lightsOn : text.lightsOff}</button>
	</nav>
</header>
