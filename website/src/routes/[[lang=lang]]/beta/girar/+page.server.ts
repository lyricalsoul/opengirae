import { drawPage } from '#lib/server/player/draws.ts';
import { signedIn } from '#lib/server/player/page.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async (event) => {
	const { player, ban } = await signedIn(event);
	return player ? { game: await drawPage(player), name: player.user.displayName, ban: null } : { game: null, name: ban.name, ban };
};
