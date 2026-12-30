import { redirect } from '@sveltejs/kit';
import type { Handle } from '@sveltejs/kit/hooks';
import { LOCALES, toLocale, type Locale } from '@girae/i18n';
import { HTML_LANG, localized } from '../i18n';

const VARY = 'Accept-Language, Cookie';
const YEAR = 60 * 60 * 24 * 365;

// the first of our languages the browser asks for. any other language reads english, and no header stays in portuguese
export function pickLocale(header: string | null): Locale {
	const wanted = (header ?? '')
		.split(',')
		.map((part) => {
			const [tag = '', q = 'q=1'] = part.split(';').map((s) => s.trim());
			return { tag: tag.toLowerCase(), weight: Number(q.replace('q=', '')) };
		})
		.filter(({ tag, weight }) => /^[a-z]{2,3}(-|$)/.test(tag) && weight > 0)
		.sort((a, b) => b.weight - a.weight)
		.map(({ tag }) => tag);
	return toLocale(wanted.find((tag) => LOCALES.some((locale) => tag.split('-')[0] === locale)) ?? wanted[0]);
}

export const handleLocale: Handle = async ({ event, resolve }) => {
	const { url, params, route, cookies, request } = event;
	const isPublic = !!route.id?.startsWith('/[[lang=lang]]');
	const locale: Locale = params.lang === 'en' ? 'en' : 'pt';

	if (isPublic) {
		const chosen = LOCALES.find((l) => l === url.searchParams.get('lang'));
		if (chosen) {
			cookies.set('lang', chosen, { path: '/', maxAge: YEAR, sameSite: 'lax' });
			const rest = new URLSearchParams(url.searchParams);
			rest.delete('lang');
			redirect(303, localized(url.pathname, chosen) + (rest.size ? `?${rest}` : ''));
		}
		const saved = LOCALES.find((l) => l === cookies.get('lang'));
		if (locale === 'pt' && (saved ?? pickLocale(request.headers.get('accept-language'))) === 'en') {
			return new Response(null, { status: 302, headers: { location: localized(url.pathname, 'en') + url.search, vary: VARY } });
		}
	}

	const response = await resolve(event, { transformPageChunk: ({ html }) => html.replace('%lang%', HTML_LANG[locale]) });
	if (isPublic) response.headers.append('vary', VARY);
	return response;
};
