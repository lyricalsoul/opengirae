import { purseOf } from '#lib/server/player/draws.ts';
import { noticesPage } from '#lib/server/player/notices.ts';
import { signedIn } from '#lib/server/player/page.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async (event) => {
	const { player, ban } = await signedIn(event);
	if (!player) return { name: ban.name, message: ban.message, shown: null };
	const shown = await noticesPage(player.user, event.url, event.params.lang === 'en' ? 'en' : 'pt');
	return { name: player.user.displayName, purse: purseOf(player.user), shown };
};
