import { redirect } from '@sveltejs/kit';
import { localized } from '$lib/i18n';
import { drawPage } from '$lib/server/player/draws';
import { readCredentials } from '$lib/server/player/request';
import { resolvePlayer } from '$lib/server/player/resolve';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async (event) => {
	event.setHeaders({ 'cache-control': 'private, no-store' });
	const player = await resolvePlayer(readCredentials(event));
	if (player.state === 'banned') return { game: null, name: player.user.displayName, message: player.user.banMessage };
	if (player.state !== 'ready') redirect(303, localized('/beta/entrar', event.params.lang === 'en' ? 'en' : 'pt'));
	return { game: await drawPage(player), name: player.user.displayName, message: null };
};
