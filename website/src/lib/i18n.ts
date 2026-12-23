import type { Locale } from '@girae/i18n';
import type * as en from '@girae/i18n/en/site/index';
import type * as pt from '@girae/i18n/pt/site/index';

export type SiteTexts = typeof pt | typeof en;

export const HTML_LANG: Record<Locale, string> = { pt: 'pt-BR', en: 'en' };

// portuguese lives at the root, the other languages under their code
export function localized(path: string, locale: Locale): string {
	const bare = path.replace(/^\/en(?=\/|$)/, '');
	return locale === 'pt' ? bare || '/' : `/${locale}${bare === '/' ? '' : bare}`;
}
