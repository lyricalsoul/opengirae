import { accountPage } from '#lib/server/player/web/page.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = () => accountPage();
