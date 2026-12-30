import { createCaller } from '#lib/trpc/router.ts';
import { createContext } from '#lib/trpc/context.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async (event) => {
	const auctions = await createCaller(await createContext(event)).auctions.list({ limit: 50 });
	return { auctions };
};
