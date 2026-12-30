<script lang="ts">
	import { page } from '$app/state';
	import { fill, type Locale } from '@girae/i18n';
	import { HTML_LANG, type SiteTexts } from '$lib/i18n';

	let { of }: { of: { page: number; pages: number } } = $props();
	const locale = $derived(page.data.locale as Locale);
	const t = $derived((page.data.site as SiteTexts).cards);
	const num = (n: number) => n.toLocaleString(HTML_LANG[locale]);
	const to = (n: number) => {
		const params = new URLSearchParams(page.url.searchParams);
		if (n > 1) params.set('pagina', String(n));
		else params.delete('pagina');
		return `?${params}`;
	};
</script>

{#if of.pages > 1}
	<nav>
		{#if of.page > 1}<a class="btn" rel="prev" href={to(of.page - 1)}>{t.previous}</a>{/if}
		<span>{fill(t.pageOf, { page: num(of.page), pages: num(of.pages) })}</span>
		{#if of.page < of.pages}<a class="btn" rel="next" href={to(of.page + 1)}>{t.next}</a>{/if}
	</nav>
{/if}

<style>
	nav {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: center;
		gap: 1rem 1.5rem;
		padding: 2.5rem var(--gut) 3rem;
		font-weight: 700;
	}
</style>
