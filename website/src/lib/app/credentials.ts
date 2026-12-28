import { retrieveRawInitData } from '@tma.js/sdk-svelte';

export type Surface = 'telegram' | 'discord' | 'browser';

// how this page proves who is playing: init data on telegram, a token kept in memory on discord, a cookie in a browser
let discordToken: string | undefined;
let refused: (() => void) | undefined;

export function initData(): string | undefined {
	try {
		return retrieveRawInitData() || undefined;
	} catch {
		return undefined;
	}
}

export function detectSurface(): Surface {
	const query = new URLSearchParams(location.search);
	if (query.has('frame_id') && query.has('instance_id')) return 'discord';
	return initData() ? 'telegram' : 'browser';
}

export function setDiscordToken(token: string | undefined) {
	discordToken = token;
}

export function credentialHeaders(): Record<string, string> {
	if (discordToken) return { 'x-player-session': discordToken };
	const data = initData();
	return data ? { 'x-tma-init-data': data } : {};
}

// playerProcedure's refusals. the other FORBIDDEN and NOT_FOUND are about one screen
const REFUSALS = ['signed_out', 'expired', 'stale', 'invalid', 'never_played', 'banned'];

export function onRefused(run: () => void) {
	refused = run;
}

export function noticeError(message: string) {
	if (REFUSALS.includes(message)) refused?.();
}
