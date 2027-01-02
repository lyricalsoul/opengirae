import { toast } from '#lib/stores/toast.svelte.ts';
import { t, useLanguage } from '#lib/app/texts.ts';
import { mapAssets, type HostMapping } from '#lib/app/assets.ts';
import { credentialHeaders, detectSurface, onRefused, setDiscordToken, type Surface } from '#lib/app/credentials.ts';
import { who } from '#lib/errors/who.ts';
import { signInWithActivity } from '#lib/app/discord.ts';

export type ProviderId = 'telegram' | 'discord';
export type Gate =
	| 'loading' | 'ready' | 'offline'
	| 'signed_out' | 'expired' | 'failed' | 'denied'
	| 'never_played' | 'banned' | 'stale';
export type LoginConfig = { providers: ProviderId[]; discordClientId: string | null; activityHosts: HostMapping[] };

type Session =
	| { state: 'ready'; platform: string; id: number; name: string; language: string | null }
	| { state: 'banned'; message: string | null; language: string | null }
	| { state: 'signed_out' | 'expired' | 'stale' | 'invalid' | 'never_played' };

export const auth = $state<{
	gate: Gate;
	surface: Surface;
	providers: ProviderId[];
	discordClientId: string | null;
	// the provider being used, or that failed
	provider?: ProviderId;
	// a sign-in is under way, so the spinner says so
	entering: boolean;
	player?: { name: string; platform: string };
	banMessage?: string | null;
}>({ gate: 'loading', surface: 'browser', providers: [], discordClientId: null, entering: false });

async function readSession(): Promise<Session | undefined> {
	try {
		const res = await fetch('/api/player/session', { headers: credentialHeaders(), signal: AbortSignal.timeout(10_000) });
		return res.ok ? await res.json() : undefined;
	} catch (e) {
		console.log('[login] could not read the session', e);
		return undefined;
	}
}

function show(session: Session | undefined) {
	auth.entering = false;
	if (!session) {
		auth.gate = 'offline';
		return;
	}
	// before the screen is drawn: texts don't change once they are on it
	if ('language' in session && session.language) useLanguage(session.language);
	if (session.state === 'ready') {
		auth.player = { name: session.name, platform: session.platform };
		who.id = session.id;
	}
	if (session.state === 'banned') auth.banMessage = session.message;
	// init data that doesn't check out is also fixed by opening the app again
	auth.gate = session.state === 'invalid' ? 'stale' : session.state;
}

async function enterDiscord() {
	auth.gate = 'loading';
	auth.entering = true;
	auth.provider = 'discord';
	setDiscordToken(undefined);
	const result = auth.discordClientId ? await signInWithActivity(auth.discordClientId) : ({ state: 'failed' } as const);
	if (result.state !== 'signed_in') {
		auth.entering = false;
		auth.gate = result.state;
		return;
	}
	setDiscordToken(result.token);
	const session = await readSession();
	// just made, so it can only be expired if something is wrong: trying again here would loop
	if (session?.state === 'expired' || session?.state === 'signed_out') {
		auth.entering = false;
		auth.gate = 'failed';
		return;
	}
	show(session);
}

async function check() {
	const session = await readSession();
	// inside discord an expired session renews by itself
	if (auth.surface === 'discord' && (session?.state === 'expired' || session?.state === 'signed_out')) return enterDiscord();
	show(session);
}

export async function retry() {
	if (auth.surface === 'discord') return enterDiscord();
	auth.gate = 'loading';
	await check();
}

export function chooseAccount() {
	auth.gate = 'signed_out';
}

// `login` and `with` are what the provider's callback left in the address
export async function startAuth(config: LoginConfig, login: string | null, provider: string | null) {
	auth.surface = detectSurface();
	who.openedIn = auth.surface;
	auth.providers = config.providers;
	auth.discordClientId = config.discordClientId;
	auth.provider = provider === 'telegram' || provider === 'discord' ? provider : undefined;
	onRefused(() => {
		if (auth.gate !== 'ready') return;
		auth.gate = 'loading';
		void check();
	});

	if (auth.surface === 'discord') {
		mapAssets(config.activityHosts);
		return enterDiscord();
	}
	if (auth.surface === 'browser') {
		auth.entering = login === 'done';
		if (auth.provider && (login === 'failed' || login === 'never_played')) {
			auth.gate = login;
			return;
		}
	}
	await check();
	if (auth.surface === 'browser' && login === 'cancelled') toast.error(t.login.cancelled);
}

export async function signOut(everywhere: boolean) {
	try {
		const res = await fetch(`/api/player/logout${everywhere ? '?everywhere' : ''}`, { method: 'POST' });
		if (!res.ok) throw new Error(String(res.status));
		auth.player = undefined;
		who.id = undefined;
		auth.gate = 'signed_out';
	} catch {
		toast.error(t.login.signOutFailed);
	}
}
