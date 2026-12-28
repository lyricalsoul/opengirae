import type { DiscordSDK } from '@discord/embedded-app-sdk';

const READY_TIMEOUT_MS = 15_000;

let sdk: DiscordSDK | undefined;

export type ActivitySignIn = { state: 'signed_in'; token: string } | { state: 'never_played' | 'denied' | 'failed' };

// loaded only inside an activity, the sdk throws anywhere else
export async function signInWithActivity(clientId: string): Promise<ActivitySignIn> {
	try {
		if (!sdk) {
			const { DiscordSDK } = await import('@discord/embedded-app-sdk');
			// its console override sends every log to the discord client
			sdk = new DiscordSDK(clientId, { disableConsoleLogOverride: true });
		}
		await Promise.race([
			sdk.ready(),
			new Promise((_, reject) => setTimeout(() => reject(new Error('discord never got ready')), READY_TIMEOUT_MS)),
		]);
	} catch (e) {
		console.log('[discord] could not start', e);
		return { state: 'failed' };
	}

	let code: string;
	try {
		// no timeout: someone may be reading discord's permission window
		({ code } = await sdk.commands.authorize({ client_id: clientId, response_type: 'code', state: '', prompt: 'none', scope: ['identify'] }));
	} catch {
		return { state: 'denied' };
	}

	try {
		const res = await fetch('/api/player/discord/activity', {
			method: 'POST',
			signal: AbortSignal.timeout(20_000),
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ code }),
		});
		return res.ok ? await res.json() : { state: 'failed' };
	} catch {
		return { state: 'failed' };
	}
}
