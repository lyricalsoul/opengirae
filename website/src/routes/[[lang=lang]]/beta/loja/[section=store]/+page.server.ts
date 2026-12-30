import type { StoreSection } from '$lib/landing/play/keys';
import { purseOf } from '$lib/server/player/draws';
import { signedIn } from '$lib/server/player/page';
import { sectionPage } from '$lib/server/player/store';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async (event) => {
	const { player, ban } = await signedIn(event);
	if (!player) return { name: ban.name, message: ban.message, shown: null };
	return { name: player.user.displayName, purse: purseOf(player.user), shown: await sectionPage(player, event.params.section as StoreSection, event.url) };
};
