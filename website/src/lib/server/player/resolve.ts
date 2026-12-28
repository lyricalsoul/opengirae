import { parse, validate } from '@tma.js/init-data-node';
import { env } from '$env/dynamic/private';
import { PlayerSessionsDB, type PlayerSession } from '@girae/database/playerSessions';
import { UsersDB, type Platform } from '@girae/database/users';
import { authBypassEnabled } from '../../trpc/middleware/authBypass';

// what a request brought to say who it is. see readCredentials
export type Credentials = { tmaInitData?: string | null; sessionToken?: string | null };

// who is playing, however they got in. nothing after this knows how that was proved
export type Player = PlayerSession;
export type Resolved =
	| ({ state: 'ready' | 'banned' } & Player)
	| { state: 'never_played'; platform: Platform; platformId: string }
	// stale: init data over 24 hours old. expired: a session that ended or was signed out
	| { state: 'signed_out' | 'stale' | 'invalid' | 'expired' };

const DEV_BYPASS_TELEGRAM_ID = '1889562226';

const withBan = (player: Player): Resolved => ({ state: player.user.isBanned ? 'banned' : 'ready', ...player });

async function byAccount(platform: Platform, platformId: string): Promise<Resolved> {
	const user = await UsersDB.findAccount(platform, platformId);
	return user ? withBan({ user, platform, platformId }) : { state: 'never_played', platform, platformId };
}

function readInitData(initData: string): { id: string } | { state: 'stale' | 'invalid' } {
	const token = env.TELEGRAM_TOKEN;
	if (!token) throw new Error('TELEGRAM_TOKEN is not set');
	try {
		// the signature alone first, so only real init data can be called stale
		validate(initData, token, { expiresIn: 0 });
	} catch {
		return { state: 'invalid' };
	}
	try {
		validate(initData, token);
	} catch {
		return { state: 'stale' };
	}
	try {
		const id = parse(initData).user?.id;
		return id === undefined ? { state: 'invalid' } : { id: String(id) };
	} catch {
		return { state: 'invalid' };
	}
}

async function fromCredentials({ tmaInitData, sessionToken }: Credentials): Promise<Resolved> {
	// init data never falls back to a cookie: the webview could be holding someone else's
	if (tmaInitData) {
		const read = readInitData(tmaInitData);
		return 'id' in read ? byAccount('telegram', read.id) : read;
	}
	if (sessionToken) {
		const session = await PlayerSessionsDB.resolve(sessionToken);
		return session ? withBan(session) : { state: 'expired' };
	}
	return { state: 'signed_out' };
}

export async function resolvePlayer(credentials: Credentials): Promise<Resolved> {
	const found = await fromCredentials(credentials);
	const unproved = found.state === 'signed_out' || found.state === 'stale' || found.state === 'invalid' || found.state === 'expired';
	return unproved && authBypassEnabled() ? byAccount('telegram', DEV_BYPASS_TELEGRAM_ID) : found;
}
