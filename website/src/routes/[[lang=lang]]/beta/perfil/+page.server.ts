import { purseOf } from '#lib/server/player/draws.ts';
import { signedIn } from '#lib/server/player/page.ts';
import { profilePage } from '#lib/server/player/profile.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async (event) => {
	const { player, ban } = await signedIn(event);
	if (!player) return { name: ban.name, message: ban.message, shown: null };
	return { name: player.user.displayName, handle: player.user.handle, purse: purseOf(player.user), shown: await profilePage(player) };
};
