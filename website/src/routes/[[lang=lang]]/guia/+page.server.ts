import { SettingsDB } from '@girae/database/settings';
import type { PageServerLoad } from './$types';

// the guide has to open even when the database doesn't answer
export const load: PageServerLoad = async () => {
	const state = await SettingsDB.getState().catch(() => undefined);
	return { open: { market: !!state?.enableTradeMarket, prestige: !!state?.enablePrestige } };
};
