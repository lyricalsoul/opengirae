import { purseOf } from '$lib/server/player/draws';
import { signedIn } from '$lib/server/player/page';
import { editorPage } from '$lib/server/player/profile';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async (event) => {
	const { player, ban } = await signedIn(event);
	if (!player) return { name: ban.name, message: ban.message, shown: null };
	return { name: player.user.displayName, purse: purseOf(player.user), shown: await editorPage(player, event.url) };
};
