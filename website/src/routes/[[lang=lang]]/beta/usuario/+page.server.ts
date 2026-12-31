import { redirect } from '@sveltejs/kit';
import { WebAccountsDB } from '@girae/database/webAccounts';
import { localized } from '#lib/i18n.ts';
import { signedIn } from '#lib/server/player/page.ts';
import { offerHandle } from '#lib/server/player/request.ts';
import type { PageServerLoad } from './$types';

// players from the bot have no @ until they pick one here. it never comes from telegram or discord
export const load: PageServerLoad = async (event) => {
	const { player } = await signedIn(event);
	if (!player || player.user.handle) redirect(303, localized('/beta/girar', event.params.lang === 'en' ? 'en' : 'pt'));
	offerHandle(event, player.user.id);
	return { card: player.user.favoriteCardId ? await WebAccountsDB.cardToShow(player.user.favoriteCardId) : undefined };
};
