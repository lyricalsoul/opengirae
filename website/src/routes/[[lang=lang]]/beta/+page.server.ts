import { redirect } from '@sveltejs/kit';
import { localized } from '#lib/i18n.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = ({ params }) => redirect(307, localized('/beta/criar', params.lang === 'en' ? 'en' : 'pt'));
