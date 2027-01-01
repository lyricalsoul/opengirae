import { error } from '@sveltejs/kit';
import { chatPage } from '#lib/server/player/chat.ts';
import { purseOf } from '#lib/server/player/draws.ts';
import { signedIn } from '#lib/server/player/page.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async (event) => {
	const { player, ban } = await signedIn(event);
	if (!player) return { name: ban.name, ban, shown: null };
	const shown = await chatPage(player.user, event.params.room ? Number(event.params.room) : undefined);
	if (!shown) error(404);
	return { name: player.user.displayName, purse: purseOf(player.user), shown };
};
