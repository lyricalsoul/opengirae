import { env } from '$env/dynamic/private';
import { PROVIDER_TIMEOUT_MS, type Identity, type LoginProvider } from './types';

const API = 'https://discord.com/api';

// the bot uses the same IP: 10,000 refused requests in 10 minutes gets it blocked by discord, and a 429 counts
let waitUntil = 0;

async function call(path: string, init: RequestInit): Promise<any> {
	if (Date.now() < waitUntil) throw new Error('discord asked us to wait');
	const res = await fetch(`${API}${path}`, { ...init, signal: AbortSignal.timeout(PROVIDER_TIMEOUT_MS) });
	if (res.status === 429) waitUntil = Date.now() + (Number(res.headers.get('retry-after')) || 5) * 1000;
	if (!res.ok) throw new Error(`discord answered ${res.status} to ${path}`);
	return res.json();
}

async function identify(body: Record<string, string>): Promise<Identity> {
	const { access_token: token } = await call('/oauth2/token', {
		method: 'POST',
		headers: {
			'content-type': 'application/x-www-form-urlencoded',
			authorization: `Basic ${btoa(`${env.DISCORD_CLIENT_ID}:${env.DISCORD_CLIENT_SECRET}`)}`,
		},
		body: new URLSearchParams({ grant_type: 'authorization_code', ...body }),
	});
	if (typeof token !== 'string') throw new Error('discord sent no token');
	// used this once and never kept
	const { id } = await call('/users/@me', { headers: { authorization: `Bearer ${token}` } });
	// a string, always: these don't fit in a number
	if (typeof id !== 'string' || !/^\d{15,21}$/.test(id)) throw new Error('discord sent no user id');
	return { platform: 'discord', platformId: id };
}

const configured = () => !!(env.DISCORD_CLIENT_ID && env.DISCORD_CLIENT_SECRET);

export const discord: LoginProvider = {
	configured,
	authorizeUrl({ state, challenge, redirectUri }) {
		const url = new URL('https://discord.com/oauth2/authorize');
		url.search = new URLSearchParams({
			client_id: env.DISCORD_CLIENT_ID!, response_type: 'code', scope: 'identify',
			redirect_uri: redirectUri, state, code_challenge: challenge, code_challenge_method: 'S256',
		}).toString();
		return url;
	},
	identify: ({ code, verifier, redirectUri }) => identify({ code, redirect_uri: redirectUri, code_verifier: verifier }),
};

export const activityEnabled = () => configured() && env.DISCORD_ACTIVITY === '1';

// unverified claim 4: the code the sdk gives inside discord is exchanged without a redirect_uri
export const identifyActivity = (code: string) => identify({ code });
