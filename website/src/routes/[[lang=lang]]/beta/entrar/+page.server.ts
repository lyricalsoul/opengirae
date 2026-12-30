import { accountPage } from '$lib/server/player/web/page';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = () => accountPage();
