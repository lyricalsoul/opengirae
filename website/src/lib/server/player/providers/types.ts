import type { Platform } from '@girae/database/users';

export type Identity = { platform: Platform; platformId: string };

// a way to sign in. all it does is prove an identity: sessions, bans and routes never look at it again
export interface LoginProvider {
	configured(): boolean;
	authorizeUrl(request: { state: string; challenge: string; nonce: string; redirectUri: string }): URL;
	// throws when the provider doesn't vouch for anyone
	identify(answer: { code: string; verifier: string; nonce: string; redirectUri: string }): Promise<Identity>;
}

export const PROVIDER_TIMEOUT_MS = 8000;
