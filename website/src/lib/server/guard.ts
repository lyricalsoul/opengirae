import type { Handle } from '@sveltejs/kit/hooks';

// a page asks for less than 20 things at once. without a limit, one request could be hundreds
export const MAX_BATCH = 50;

const HEADERS = { 'x-content-type-options': 'nosniff', 'referrer-policy': 'strict-origin-when-cross-origin' };

export const handleGuard: Handle = async ({ event, resolve }) => {
	const { pathname, protocol } = event.url;
	if (pathname.startsWith('/trpc/') && decodeURIComponent(pathname).split(',').length > MAX_BATCH) return new Response(null, { status: 413 });

	const response = await resolve(event);
	for (const [name, value] of Object.entries(HEADERS)) response.headers.set(name, value);
	if (protocol === 'https:') response.headers.set('strict-transport-security', 'max-age=31536000');
	// telegram and discord open the mini app inside of theirs, and nobody opens anything else
	if (!/^\/app(\/|$)/.test(pathname)) response.headers.set('content-security-policy', "frame-ancestors 'none'");
	return response;
};

// ponytail: counted in this process, so it starts over with a deploy. move it to dragonfly if the site ever runs twice
export function limiter(max: number, everyMs: number) {
	let since = 0;
	let used = new Map<number, number>();
	return (who: number, now = Date.now()): boolean => {
		if (now - since >= everyMs) [since, used] = [now, new Map()];
		const n = (used.get(who) ?? 0) + 1;
		used.set(who, n);
		return n <= max;
	};
}
