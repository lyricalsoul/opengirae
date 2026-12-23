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

// read once: the server only renders the spinner, so nothing is drawn before the browser runs this
export const locale = detect();
export const t = { pt, en }[locale];

export const num = (value: number) => value.toLocaleString('en-US');
export const coins = (count: number) => fill(t.common.coins, { count: num(count) });
export const pick = <T>(forms: { one: T; other: T }, count: number) => plural(locale, forms, count);
export { fill };
