import { createCaller } from '$lib/trpc/router';
import { createContext } from '$lib/trpc/context';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async (event) => {
	// events have a page of their own
	const categories = (await createCaller(await createContext(event)).categories.list()).filter((c) => !c.eventStartsAt);
	return { categories };
};
