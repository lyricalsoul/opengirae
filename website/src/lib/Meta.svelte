<script lang="ts">
	import { LOCALES, type Locale } from '@girae/i18n';
	import { page } from '$app/state';
	import { HTML_LANG, localized, type SiteTexts } from '#lib/i18n.ts';
	import { previewImage, type Preview } from '#lib/preview.ts';

	let { title, description, preview }: { title: string; description: string; preview: Preview } = $props();
	const locale = $derived(page.data.locale as Locale);
	const OG_LOCALE: Record<Locale, string> = { pt: 'pt_BR', en: 'en_US' };
</script>

<!-- link previews don't run scripts or follow relative addresses, so everything here is absolute and rendered on the server -->
<svelte:head>
	<title>{title}</title>
	<meta name="description" content={description} />
	{#each LOCALES as other (other)}
		<link rel="alternate" hreflang={HTML_LANG[other]} href="{page.url.origin}{localized(page.url.pathname, other)}" />
	{/each}
	<link rel="alternate" hreflang="x-default" href="{page.url.origin}{localized(page.url.pathname, 'pt')}" />
	<link rel="canonical" href="{page.url.origin}{page.url.pathname}" />
	<meta property="og:type" content="website" />
	<meta property="og:site_name" content="Giraê" />
	<meta property="og:title" content={title} />
	<meta property="og:description" content={description} />
	<meta property="og:url" content="{page.url.origin}{page.url.pathname}" />
	<meta property="og:image" content="{page.url.origin}{previewImage(preview, locale)}" />
	<meta property="og:image:type" content="image/jpeg" />
	<meta property="og:image:width" content="1200" />
	<meta property="og:image:height" content="630" />
	<meta property="og:image:alt" content={(page.data.site as SiteTexts).header.preview} />
	<meta property="og:locale" content={OG_LOCALE[locale]} />
	{#each LOCALES.filter((other) => other !== locale) as other (other)}
		<meta property="og:locale:alternate" content={OG_LOCALE[other]} />
	{/each}
	<meta name="twitter:card" content="summary_large_image" />
	<!-- the stripe beside the preview on discord -->
	<meta name="theme-color" content="#ff2e88" />
</svelte:head>
