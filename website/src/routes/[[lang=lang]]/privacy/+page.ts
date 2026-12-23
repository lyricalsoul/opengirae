import type { PageLoad } from './$types';

export const load: PageLoad = async ({ params }) => ({
	Policy: (params.lang === 'en' ? await import('$lib/privacy/en.svelte') : await import('$lib/privacy/pt.svelte')).default
});
