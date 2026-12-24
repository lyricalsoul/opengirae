import type { PageLoad } from './$types';

export const load: PageLoad = async ({ params, data }) => ({
	...data,
	guide: params.lang === 'en' ? await import('@girae/i18n/en/guide/index') : await import('@girae/i18n/pt/guide/index')
});
