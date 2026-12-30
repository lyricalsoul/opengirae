import { createCaller } from '#lib/trpc/router.ts';
import { createContext } from '#lib/trpc/context.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async (event) => {
	const caller = createCaller(await createContext(event));
	const [rarities, categories] = await Promise.all([caller.cards.rarities(), caller.categories.list()]);
	return { rarities, categories };
};
