import { redirect } from '@sveltejs/kit';
import { SettingsDB } from '@girae/database/settings';
import { localized } from '#lib/i18n.ts';
import { purseOf } from '#lib/server/player/draws.ts';
import { signedIn } from '#lib/server/player/page.ts';
import { ascensionOf } from '#lib/server/player/prestige.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async (event) => {
	const { player, ban } = await signedIn(event);
	if (!player) return { name: ban.name, message: ban.message, shown: null };
	const { user } = player;
	const locale = event.params.lang === 'en' ? 'en' : 'pt';
	if (!(await SettingsDB.isPrestigeEnabled())) redirect(303, localized('/beta/loja', locale));
	const shown = await ascensionOf(user);
	// that page says why it can't happen now
	if (shown.state === 'no') redirect(303, localized('/beta/loja/prestigio', locale));
	return { name: user.displayName, purse: purseOf(user), prestige: user.prestige, shown };
};
