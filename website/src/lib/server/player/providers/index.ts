import { discord } from './discord';
import { telegram } from './telegram';
import type { LoginProvider } from './types';

// the giraê web's own login is one more entry here, with platform 'web'
const PROVIDERS = { telegram, discord } satisfies Record<string, LoginProvider>;

export type ProviderId = keyof typeof PROVIDERS;

export function findProvider(id: string | undefined): { id: ProviderId; provider: LoginProvider } | undefined {
	if (!id || !Object.hasOwn(PROVIDERS, id)) return undefined;
	const provider = PROVIDERS[id as ProviderId];
	return provider.configured() ? { id: id as ProviderId, provider } : undefined;
}

export const configuredProviders = () => (Object.keys(PROVIDERS) as ProviderId[]).filter((id) => PROVIDERS[id].configured());
