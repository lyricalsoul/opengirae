import { redirect } from '@sveltejs/kit';
import { localized } from '#lib/i18n.ts';
import type { MarketTab } from '#lib/landing/play/keys.ts';
import { purseOf } from '#lib/server/player/draws.ts';
import { marketPage } from '#lib/server/player/market.ts';
import { signedIn } from '#lib/server/player/page.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async (event) => {
	const { player, ban } = await signedIn(event);
	if (!player) return { name: ban.name, message: ban.message, market: null };
	const market = await marketPage(player.user, event.params.tab as MarketTab | undefined, event.url);
	if (!market) redirect(303, localized('/beta/mercado/leiloes', event.params.lang === 'en' ? 'en' : 'pt'));
	return { name: player.user.displayName, purse: purseOf(player.user), market };
};
