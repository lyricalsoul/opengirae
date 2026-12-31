import { redirect } from '@sveltejs/kit';
import { ReportsDB } from '@girae/database/reports';
import type { LayoutServerLoad } from './$types';

export const load: LayoutServerLoad = async ({ locals, url }) => {
	if (!locals.session && url.pathname !== '/admin/login') {
		redirect(302, '/admin/login');
	}

	return { user: locals.user, openReports: locals.session ? await ReportsDB.countOpen() : 0 };
};
