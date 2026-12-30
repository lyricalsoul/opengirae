import type { RequestEvent } from '@sveltejs/kit';
import { env } from '#lib/server/env.ts';
import { LiveDB } from '@girae/database/live';
import { readCredentials } from './request';
import { resolvePlayer } from './resolve';

const answer = (body: object, status = 200) => Response.json(body, { status, headers: { 'cache-control': 'no-store' } });

// the login never leaves this server: what the live service gets is a ticket that works once, for 30 seconds
export async function giveLiveTicket(event: Pick<RequestEvent, 'url' | 'cookies' | 'request'>) {
	if (!env.LIVE_URL || !(await LiveDB.isEnabled())) return answer({ state: 'off' }, 404);
	const credentials = readCredentials(event);
	const player = await resolvePlayer(credentials);
	if (player.state !== 'ready') return answer({ state: player.state }, 401);

	// with init data the session wasn't what proved who it is
	const ticket = await LiveDB.createTicket(player, credentials.tmaInitData ? null : credentials.sessionToken);
	return ticket ? answer({ state: 'ready', url: env.LIVE_URL, ticket }) : answer({ state: 'wait' }, 429);
}
