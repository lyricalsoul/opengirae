import type { Locale } from '@girae/i18n';
import { HTML_LANG, type SiteTexts } from '#lib/i18n.ts';

const daysAgo = (at: string) => Math.round((new Date().setHours(0, 0, 0, 0) - new Date(at).setHours(0, 0, 0, 0)) / 86_400_000);
export const timeOf = (at: string, locale: Locale) => new Date(at).toLocaleTimeString(HTML_LANG[locale], { timeStyle: 'short' });

export function dayOf(at: string, locale: Locale, t: SiteTexts['chat']): string {
	const ago = daysAgo(at);
	return ago < 1 ? t.today : ago === 1 ? t.yesterday : new Date(at).toLocaleDateString(HTML_LANG[locale], { day: 'numeric', month: 'long' });
}
// in a list: the time today, and the day before that
export function whenOf(at: string, locale: Locale, t: SiteTexts['chat']): string {
	const ago = daysAgo(at);
	return ago < 1 ? timeOf(at, locale) : ago === 1 ? t.yesterday.toLowerCase() : new Date(at).toLocaleDateString(HTML_LANG[locale], { day: '2-digit', month: '2-digit' });
}
