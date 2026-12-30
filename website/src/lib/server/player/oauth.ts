import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { redirect, type RequestEvent } from '@sveltejs/kit';
import { env } from '#lib/server/env.ts';
import { warn } from '@girae/common/logger';
import { PlayerSessionsDB } from '@girae/database/playerSessions';
import { LOCALES, type Locale } from '@girae/i18n';
import { screenQuery } from '../../app/screens';
import { localized } from '../../i18n';
import { findProvider, type ProviderId } from './providers';
import { cookieName, cookieOptions, cookieToken, setSessionCookie } from './request';

const FLOW = 'girae_login';
const FLOW_SECONDS = 10 * 60;

type Flow = { provider: ProviderId; state: string; verifier: string; nonce: string; screen: string; beta?: Locale; until: number };
type Outcome = 'done' | 'cancelled' | 'failed' | 'never_played';
type Event = Pick<RequestEvent, 'url' | 'cookies' | 'params'>;

const random = () => randomBytes(32).toString('base64url');

function sign(body: string): string {
	if (!env.BETTER_AUTH_SECRET) throw new Error('BETTER_AUTH_SECRET is not set');
	// the prefix keeps it apart from what staff login signs with the same secret
	return createHmac('sha256', env.BETTER_AUTH_SECRET).update(`player-login:${body}`).digest('base64url');
}

function seal(flow: Flow): string {
	const body = Buffer.from(JSON.stringify(flow)).toString('base64url');
	return `${body}.${sign(body)}`;
}

function unseal(value: string | undefined): Flow | undefined {
	const [body, signature] = value?.split('.') ?? [];
	if (!body || !signature) return undefined;
	const [given, expected] = [Buffer.from(signature), Buffer.from(sign(body))];
	if (given.length !== expected.length || !timingSafeEqual(given, expected)) return undefined;
	const flow = JSON.parse(Buffer.from(body, 'base64url').toString()) as Flow;
	return flow.until > Date.now() ? flow : undefined;
}

const redirectUriOf = (url: URL, id: ProviderId) => `${url.origin}/api/player/${id}/callback`;

export function startLogin({ url, cookies, params }: Event): Response {
	const found = findProvider(params.provider);
	if (!found) return new Response('Not found', { status: 404 });

	const flow: Flow = {
		provider: found.id, state: random(), verifier: random(), nonce: random(),
		screen: screenQuery(url.searchParams).toString(), beta: LOCALES.find((l) => l === url.searchParams.get('beta')), until: Date.now() + FLOW_SECONDS * 1000,
	};
	cookies.set(cookieName(url, FLOW), seal(flow), { ...cookieOptions(url), maxAge: FLOW_SECONDS });
	const challenge = createHash('sha256').update(flow.verifier).digest('base64url');
	redirect(303, found.provider.authorizeUrl({ state: flow.state, nonce: flow.nonce, challenge, redirectUri: redirectUriOf(url, found.id) }).toString(), { external: true });
}

export async function finishLogin(event: Event): Promise<Response> {
	const { url, cookies, params } = event;
	const found = findProvider(params.provider);
	if (!found) return new Response('Not found', { status: 404 });

	const flow = unseal(cookies.get(cookieName(url, FLOW)));
	cookies.delete(cookieName(url, FLOW), cookieOptions(url));

	const back = (login: Outcome): never => {
		const query = new URLSearchParams(flow?.screen);
		query.set('login', login);
		query.set('with', found.id);
		// started on /beta/entrar, so it ends there too
		if (flow?.beta) redirect(303, localized(login === 'done' ? '/beta/girar' : `/beta/entrar?${query}`, flow.beta));
		redirect(303, `/app?${query}`);
	};

	// checked before anything else, so nobody can finish a sign-in this browser didn't start
	if (!flow || flow.provider !== found.id || url.searchParams.get('state') !== flow.state) return back('failed');
	if (url.searchParams.get('error') === 'access_denied') return back('cancelled');
	const code = url.searchParams.get('code');
	if (!code) return back('failed');

	let token: string | null;
	try {
		const identity = await found.provider.identify({ code, verifier: flow.verifier, nonce: flow.nonce, redirectUri: redirectUriOf(url, found.id) });
		token = await PlayerSessionsDB.create(identity.platform, identity.platformId);
		const previous = cookieToken(event);
		if (token && previous) await PlayerSessionsDB.end(previous);
	} catch (e) {
		warn('login', `${found.id} sign-in failed: ${e instanceof Error ? e.message : e}`);
		return back('failed');
	}
	if (!token) return back('never_played');
	setSessionCookie(event, token);
	return back('done');
}
