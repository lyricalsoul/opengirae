<script lang="ts">
	import { page } from '$app/state';
	import { LOCALES } from '@girae/i18n';
	import { HTML_LANG, localized } from '$lib/i18n';

	let { children } = $props();
</script>

<svelte:head>
	{#each LOCALES as locale (locale)}
		<link rel="alternate" hreflang={HTML_LANG[locale]} href="{page.url.origin}{localized(page.url.pathname, locale)}" />
	{/each}
	<link rel="alternate" hreflang="x-default" href="{page.url.origin}{localized(page.url.pathname, 'pt')}" />
</svelte:head>

{@render children()}
