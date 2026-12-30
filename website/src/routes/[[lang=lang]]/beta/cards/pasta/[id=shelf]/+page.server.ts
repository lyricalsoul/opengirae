import { error } from '@sveltejs/kit';
import { parseKey } from '$lib/landing/play/keys';
import { purseOf } from '$lib/server/player/draws';
import { signedIn } from '$lib/server/player/page';
import { folderPage } from '$lib/server/player/shelf';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async (event) => {
	const { player, ban } = await signedIn(event);
	if (!player) return { name: ban.name, message: ban.message, shown: null };
	const shown = await folderPage(player.user, parseKey(event.params.id)!.id);
	if (!shown) error(404);
	return { name: player.user.displayName, purse: purseOf(player.user), shown };
};
