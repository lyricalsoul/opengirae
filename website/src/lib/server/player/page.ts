import { redirect, type RequestEvent } from '@sveltejs/kit';
import { localized } from '../../i18n';
import { readCredentials } from './request';
import { resolvePlayer, type Player } from './resolve';

// `since` is null in bans from before the date was saved
export const needsAge = ({ platform, user }: Player) => platform !== 'web' && !user.isAdult;

export type Ban = { name: string; reason: string | null; since: Date | null };

// for the pages under /beta that need a player. a ban is said on the page, and anyone else goes to sign in.
// players from the bot are asked once if they are 18, before any other page
export async function signedIn(event: Pick<RequestEvent, 'setHeaders' | 'params' | 'url' | 'cookies' | 'request'>, asking = false): Promise<{ player: Player; ban?: undefined } | { player?: undefined; ban: Ban }> {
	event.setHeaders({ 'cache-control': 'private, no-store' });
	const player = await resolvePlayer(readCredentials(event));
	if (player.state === 'banned') return { ban: { name: player.user.displayName, reason: player.user.banMessage, since: player.user.bannedAt } };
	const locale = event.params.lang === 'en' ? 'en' : 'pt';
	if (player.state !== 'ready') redirect(303, localized('/beta/entrar', locale));
	if (!asking && needsAge(player)) redirect(303, localized('/beta/idade', locale));
	return { player };
}
