import type { StoreSection } from '#lib/landing/play/keys.ts';
import { purseOf } from '#lib/server/player/draws.ts';
import { signedIn } from '#lib/server/player/page.ts';
import { sectionPage } from '#lib/server/player/store.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async (event) => {
	const { player, ban } = await signedIn(event);
	if (!player) return { name: ban.name, message: ban.message, shown: null };
	return { name: player.user.displayName, purse: purseOf(player.user), shown: await sectionPage(player, event.params.section as StoreSection, event.url) };
};
