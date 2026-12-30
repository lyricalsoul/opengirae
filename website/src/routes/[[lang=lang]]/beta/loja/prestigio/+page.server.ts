import { redirect } from '@sveltejs/kit';
import { SettingsDB } from '@girae/database/settings';
import { localized } from '#lib/i18n.ts';
import { purseOf } from '#lib/server/player/draws.ts';
import { signedIn } from '#lib/server/player/page.ts';
import { ascensionOf, prestigeShop } from '#lib/server/player/prestige.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async (event) => {
	const { player, ban } = await signedIn(event);
	if (!player) return { name: ban.name, message: ban.message, shown: null };
	if (!(await SettingsDB.isPrestigeEnabled())) redirect(303, localized('/beta/loja', event.params.lang === 'en' ? 'en' : 'pt'));
	const { user } = player;
	const [shop, ascension] = await Promise.all([prestigeShop(user), ascensionOf(user)]);
	return { name: user.displayName, purse: purseOf(user), shown: { shop, ascension } };
};
