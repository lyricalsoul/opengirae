import { purseOf } from '#lib/server/player/draws.ts';
import { signedIn } from '#lib/server/player/page.ts';
import { cardsPage } from '#lib/server/player/shelf.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async (event) => {
	const { player, ban } = await signedIn(event);
	if (!player) return { name: ban.name, message: ban.message, shown: null };
	const shown = await cardsPage(player.user, event.url);
	return { name: player.user.displayName, purse: purseOf(player.user), shown };
};
