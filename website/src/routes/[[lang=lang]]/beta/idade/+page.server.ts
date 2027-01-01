import { redirect } from '@sveltejs/kit';
import { localized } from '#lib/i18n.ts';
import { needsAge, signedIn } from '#lib/server/player/page.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async (event) => {
	const { player } = await signedIn(event, true);
	if (!player || !needsAge(player)) redirect(303, localized('/beta/girar', event.params.lang === 'en' ? 'en' : 'pt'));
};
