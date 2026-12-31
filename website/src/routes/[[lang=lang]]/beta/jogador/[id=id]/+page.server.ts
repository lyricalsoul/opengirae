import { error, redirect } from '@sveltejs/kit';
import { localized } from '#lib/i18n.ts';
import { purseOf } from '#lib/server/player/draws.ts';
import { signedIn } from '#lib/server/player/page.ts';
import { playerPage } from '#lib/server/player/player.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async (event) => {
	const { player, ban } = await signedIn(event);
	if (!player) return { name: ban.name, ban, shown: null };
	const { user } = player;
	const id = Number(event.params.id);
	if (id === user.id) redirect(303, localized('/beta/perfil', event.params.lang === 'en' ? 'en' : 'pt'));
	const shown = await playerPage(user, id);
	if (!shown) error(404, 'no player');
	return { name: user.displayName, purse: purseOf(user), shown };
};
