import { retrieveLaunchParams } from '@tma.js/sdk-svelte';
import { fill, plural, toLocale, type Locale } from '@girae/i18n';
import * as en from '@girae/i18n/en/app/index';
import * as pt from '@girae/i18n/pt/app/index';

function detect(): Locale {
	if (typeof window === 'undefined') return 'pt';
	try {
		const reported = retrieveLaunchParams().tgWebAppData?.user?.language_code;
		if (reported) return toLocale(reported);
	} catch {
		// outside telegram
	}
	return toLocale(navigator.language);
}

// the server only renders the spinner, so nothing is drawn before the browser runs this
export let locale = detect();
export let t = { pt, en }[locale];

// the gate calls it with the /idioma choice before any tab is drawn. later than that, what's on screen wouldn't change
export function useLanguage(tag: string) {
	locale = toLocale(tag);
	t = { pt, en }[locale];
}

export const num = (value: number) => value.toLocaleString('en-US');
export const coins = (count: number) => fill(t.common.coins, { count: num(count) });
export const pick = <T>(forms: { one: T; other: T }, count: number) => plural(locale, forms, count);
export { fill };
