import { createRemoteJWKSet, jwtVerify } from 'jose';
import { env } from '$env/dynamic/private';
import { PROVIDER_TIMEOUT_MS, type LoginProvider } from './types';

const ISSUER = 'https://oauth.telegram.org';
const ALGORITHMS = ['RS256', 'ES256', 'EdDSA'];
// unverified claim 1. there is no falling back to `sub`: that may be another number, and so another person
const USER_ID_CLAIM = 'id';
// bot api ids have at most 52 significant bits
const MAX_USER_ID = 2 ** 52;

let keys: ReturnType<typeof createRemoteJWKSet> | undefined;

function userIdOf(claim: unknown): string {
	const id = typeof claim === 'string' && /^[1-9]\d{0,15}$/.test(claim) ? Number(claim) : claim;
	if (typeof id !== 'number' || !Number.isInteger(id) || id <= 0 || id >= MAX_USER_ID) {
		throw new Error(`telegram's "${USER_ID_CLAIM}" claim isn't a user id, see claim 1 in the mini app auth unverified doc`);
	}
	return String(id);
}

export const telegram: LoginProvider = {
	configured: () => !!(env.TELEGRAM_OIDC_CLIENT_ID && env.TELEGRAM_OIDC_CLIENT_SECRET),

	authorizeUrl({ state, challenge, nonce, redirectUri }) {
		const url = new URL(`${ISSUER}/auth`);
		url.search = new URLSearchParams({
			client_id: env.TELEGRAM_OIDC_CLIENT_ID!, response_type: 'code', scope: 'openid profile',
			redirect_uri: redirectUri, state, nonce, code_challenge: challenge, code_challenge_method: 'S256',
		}).toString();
		return url;
	},

	async identify({ code, verifier, nonce, redirectUri }) {
		const clientId = env.TELEGRAM_OIDC_CLIENT_ID!;
		const res = await fetch(`${ISSUER}/token`, {
			method: 'POST',
			signal: AbortSignal.timeout(PROVIDER_TIMEOUT_MS),
			headers: {
				'content-type': 'application/x-www-form-urlencoded',
				authorization: `Basic ${btoa(`${clientId}:${env.TELEGRAM_OIDC_CLIENT_SECRET}`)}`,
			},
			body: new URLSearchParams({ grant_type: 'authorization_code', code, redirect_uri: redirectUri, client_id: clientId, code_verifier: verifier }),
		});
		if (!res.ok) throw new Error(`telegram answered ${res.status} to /token`);
		const { id_token: idToken } = (await res.json()) as { id_token?: unknown };
		if (typeof idToken !== 'string') throw new Error('telegram sent no id_token');

		keys ??= createRemoteJWKSet(new URL(`${ISSUER}/.well-known/jwks.json`));
		const { payload } = await jwtVerify(idToken, keys, {
			issuer: ISSUER, audience: clientId, algorithms: ALGORITHMS, requiredClaims: ['exp', 'iat'], clockTolerance: 30,
		});
		// unverified claim 7: it may not send the nonce back. PKCE already ties the code to this browser
		if (payload.nonce !== undefined && payload.nonce !== nonce) throw new Error('telegram sent back another nonce');
		return { platform: 'telegram', platformId: userIdOf(payload[USER_ID_CLAIM]) };
	},
};
