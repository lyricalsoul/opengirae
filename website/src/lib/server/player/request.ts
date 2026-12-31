import type { Cookies, RequestEvent } from '@sveltejs/kit';
import type { Credentials } from './resolve';

const DAY_SECONDS = 24 * 60 * 60;

// __Host- keeps another girae.io subdomain from setting it. browsers only take that prefix over https
export const cookieName = (url: URL, name: string) => (url.protocol === 'https:' ? `__Host-${name}` : name);
export const cookieOptions = (url: URL) => ({ path: '/', httpOnly: true, sameSite: 'lax', secure: url.protocol === 'https:' }) as const;

const SESSION = 'girae_player';

export function setSessionCookie({ cookies, url }: { cookies: Cookies; url: URL }, token: string) {
	// outlives the session, so an expired one is told apart from never having signed in
	cookies.set(cookieName(url, SESSION), token, { ...cookieOptions(url), maxAge: 60 * DAY_SECONDS });
}

export function clearSessionCookie({ cookies, url }: { cookies: Cookies; url: URL }) {
	cookies.delete(cookieName(url, SESSION), cookieOptions(url));
}

export const cookieToken = ({ cookies, url }: { cookies: Cookies; url: URL }) => cookies.get(cookieName(url, SESSION));

export function readCredentials(event: Pick<RequestEvent, 'request' | 'cookies' | 'url'>): Credentials {
	const { request, url } = event;
	const tmaInitData = request.headers.get('x-tma-init-data');
	// a header of our own and not Authorization, which discord's proxy may not pass on
	const header = request.headers.get('x-player-session');
	if (tmaInitData || header) return { tmaInitData, sessionToken: header };

	// the browser adds a cookie by itself, so a write has to come from our own page. SameSite lets sibling subdomains through,
	// and sveltekit's own check skips a body with no content type
	const changes = request.method !== 'GET' && request.method !== 'HEAD';
	if (changes && request.headers.get('origin') !== url.origin) return {};
	return { sessionToken: cookieToken(event) };
}

// the screen for picking an @ comes up by itself once, and after that it's in the settings
const OFFERED = 'girae_at';
export const handleOffered = ({ url, cookies }: Pick<RequestEvent, 'url' | 'cookies'>, userId: number) => cookies.get(cookieName(url, OFFERED)) === String(userId);
export const offerHandle = ({ url, cookies }: Pick<RequestEvent, 'url' | 'cookies'>, userId: number) =>
	cookies.set(cookieName(url, OFFERED), String(userId), { ...cookieOptions(url), maxAge: 365 * 24 * 60 * 60 });
