import { createHash, randomBytes } from 'node:crypto';
import type { RequestEvent } from '@sveltejs/kit';
import { env } from '#lib/server/env.ts';
import { mailConfigured } from '@girae/common/mail';
import { SettingsDB } from '@girae/database/settings';
import { cookieName, cookieOptions } from '../request';
import { readTraits, signalsOf, type BrowserTraits } from './signals';

export type Event = Pick<RequestEvent, 'url' | 'cookies' | 'request' | 'getClientAddress'>;

const DAY = 24 * 60 * 60;
const MAX_BODY = 4096;

export const newToken = () => randomBytes(32).toString('base64url');
export const hashOf = (token: string) => createHash('sha256').update(token).digest('hex');

// every one of them is a random token that means nothing without the database
const COOKIES = { device: 'girae_device', card: 'girae_card', code: 'girae_code', pending: 'girae_pending' } as const;
const AGES: Record<keyof typeof COOKIES, number> = { device: 365 * DAY, card: 30 * DAY, code: 60 * 60, pending: 30 * DAY };
type Jar = Pick<Event, 'url' | 'cookies'>;

export const readToken = ({ cookies, url }: Jar, name: keyof typeof COOKIES): string | undefined => {
	const value = cookies.get(cookieName(url, COOKIES[name]));
	// ours are always like this, and nothing else gets to the hash
	return value && /^[\w-]{43}$/.test(value) ? value : undefined;
};
export const keepToken = ({ cookies, url }: Jar, name: keyof typeof COOKIES, token: string) =>
	cookies.set(cookieName(url, COOKIES[name]), token, { ...cookieOptions(url), maxAge: AGES[name] });
export const dropToken = ({ cookies, url }: Jar, name: keyof typeof COOKIES) => cookies.delete(cookieName(url, COOKIES[name]), cookieOptions(url));

export const answer = (body: object, status = 200) => Response.json(body, { status, headers: { 'cache-control': 'no-store' } });

const LOCAL_ORIGIN = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;

// behind a proxy every visitor has the proxy's address until adapter-node is told which header has theirs: they would all
// share one network, and the limits would close the door on everyone. so it stays shut until that is set
export const webAccountsReady = (): boolean =>
	mailConfigured() && !!env.BETTER_AUTH_SECRET && (!!env.ADDRESS_HEADER || LOCAL_ORIGIN.test(env.ORIGIN ?? ''));

// the switch in /admin/settings. it only stops new accounts: whoever has one still signs in
export const signUpsOpen = async (): Promise<boolean> => webAccountsReady() && (await SettingsDB.areWebSignUpsEnabled());

// a write has to come from our own page, as json, and small. undefined: it didn't
export async function readBody({ request, url }: Event): Promise<Record<string, unknown> | undefined> {
	if (request.headers.get('origin') !== url.origin) return undefined;
	if (!/^application\/json\b/i.test(request.headers.get('content-type') ?? '')) return undefined;
	if (Number(request.headers.get('content-length') ?? 0) > MAX_BODY) return undefined;
	try {
		const text = await request.text();
		if (text.length > MAX_BODY) return undefined;
		const body: unknown = JSON.parse(text);
		return typeof body === 'object' && body !== null && !Array.isArray(body) ? (body as Record<string, unknown>) : undefined;
	} catch {
		return undefined;
	}
}

// who is asking, for the limits and for staff. it also gives the browser its id the first time
export function identify(event: Event, body: Record<string, unknown>) {
	const traits: BrowserTraits | undefined = readTraits(body.browser);
	if (!traits) return undefined;
	const device = readToken(event, 'device') ?? newToken();
	keepToken(event, 'device', device);
	return signalsOf(event, device, traits);
}
