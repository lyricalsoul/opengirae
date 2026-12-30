import { error } from '@sveltejs/kit';
import { publicPage } from '#lib/server/player/profile.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ params, setHeaders }) => {
	const found = await publicPage(params.at);
	if (!found) error(404);
	// going private should work right away, so nothing in between keeps it
	setHeaders({ 'cache-control': 'private, no-store' });
	return found;
};
