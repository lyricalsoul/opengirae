import { redirect, type RequestEvent } from '@sveltejs/kit';
import { localized } from '../../i18n';
import { readCredentials } from './request';
import { resolvePlayer, type Player } from './resolve';

// for the pages under /beta that need a player. a ban is said on the page, and anyone else goes to sign in
export async function signedIn(event: Pick<RequestEvent, 'setHeaders' | 'params' | 'url' | 'cookies' | 'request'>): Promise<{ player: Player; ban?: undefined } | { player?: undefined; ban: { name: string; message: string | null } }> {
	event.setHeaders({ 'cache-control': 'private, no-store' });
	const player = await resolvePlayer(readCredentials(event));
	if (player.state === 'banned') return { ban: { name: player.user.displayName, message: player.user.banMessage } };
	if (player.state !== 'ready') redirect(303, localized('/beta/entrar', event.params.lang === 'en' ? 'en' : 'pt'));
	return { player };
}
