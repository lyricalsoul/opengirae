import { redirect } from '@sveltejs/kit';
import { localized } from '#lib/i18n.ts';
import { drawPage } from '#lib/server/player/draws.ts';
import { signedIn } from '#lib/server/player/page.ts';
import { handleOffered } from '#lib/server/player/request.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async (event) => {
	const { player, ban } = await signedIn(event);
	// where every sign-in ends. once in each browser
	if (player && !player.user.handle && !handleOffered(event, player.user.id)) redirect(303, localized('/beta/usuario', event.params.lang === 'en' ? 'en' : 'pt'));
	return player ? { game: await drawPage(player), name: player.user.displayName, ban: null } : { game: null, name: ban.name, ban };
};
