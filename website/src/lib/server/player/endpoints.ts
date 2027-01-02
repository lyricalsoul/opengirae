import type { RequestEvent } from '@sveltejs/kit';
import { warn } from '@girae/common/logger';
import { PlayerSessionsDB } from '@girae/database/playerSessions';
import { activityEnabled, identifyActivity } from './providers/discord';
import { clearSessionCookie, cookieToken, readCredentials } from './request';
import { resolvePlayer } from './resolve';

type Event = Pick<RequestEvent, 'url' | 'cookies' | 'request'>;

const answer = (body: object, status = 200) => Response.json(body, { status, headers: { 'cache-control': 'no-store' } });

// what the gate shows
export async function describeSession(event: Event) {
	const credentials = readCredentials(event);
	const player = await resolvePlayer(credentials);
	if (!('user' in player)) return answer({ state: player.state });

	const { state, platform, user } = player;
	if (state === 'ready') return answer({ state, platform, id: user.id, name: user.displayName, language: user.language });

	// told once, then signed out: that screen has no way out, and the browser may be shared
	const cookie = cookieToken(event);
	if (cookie && credentials.sessionToken === cookie) {
		await PlayerSessionsDB.end(cookie);
		clearSessionCookie(event);
	}
	return answer({ state, message: user.banMessage, language: user.language });
}

export async function signOut(event: Event) {
	if (event.request.headers.get('origin') !== event.url.origin) return answer({ ok: false }, 403);
	const token = cookieToken(event);
	if (token) {
		const everywhere = event.url.searchParams.has('everywhere');
		const session = everywhere ? await PlayerSessionsDB.resolve(token) : null;
		if (session) await PlayerSessionsDB.endAll(session.user.id);
		else await PlayerSessionsDB.end(token);
	}
	clearSessionCookie(event);
	return answer({ ok: true });
}

// inside discord there is no redirect: the sdk hands the page a code, and the token only lives in that page
export async function signInActivity({ request }: Event) {
	if (!activityEnabled()) return answer({ state: 'failed' }, 404);
	const { code } = ((await request.json().catch(() => null)) ?? {}) as { code?: unknown };
	if (typeof code !== 'string' || !/^[\w.-]{6,256}$/.test(code)) return answer({ state: 'failed' }, 400);
	try {
		const { platform, platformId } = await identifyActivity(code);
		const token = await PlayerSessionsDB.create(platform, platformId);
		return answer(token ? { state: 'signed_in', token } : { state: 'never_played' });
	} catch (e) {
		warn('login', `discord activity sign-in failed: ${e instanceof Error ? e.message : e}`);
		return answer({ state: 'failed' }, 502);
	}
}
