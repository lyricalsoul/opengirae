import { redirect } from '@sveltejs/kit';
import { localized } from '#lib/i18n.ts';
import { faceOf } from '#lib/server/player/draws.ts';
import { signedIn } from '#lib/server/player/page.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async (event) => {
	const { player } = await signedIn(event);
	if (!player) redirect(303, localized('/beta/girar', event.params.lang === 'en' ? 'en' : 'pt'));
	return { me: { name: player.user.displayName, handle: player.user.handle, face: faceOf(player.user.avatarUrl) } };
};
