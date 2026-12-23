import type { Locale } from '@girae/i18n';
import type { LayoutLoad } from './$types';

export const load: LayoutLoad = async ({ params }) => {
	const locale: Locale = params.lang === 'en' ? 'en' : 'pt';
	// one import per language, so a visitor only downloads theirs
	const site = locale === 'en' ? await import('@girae/i18n/en/site/index') : await import('@girae/i18n/pt/site/index');
	return { locale, site };
};
