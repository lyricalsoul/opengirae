import { createCaller } from '$lib/trpc/router';
import { createContext } from '$lib/trpc/context';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async (event) => {
	const accounts = await createCaller(await createContext(event)).webAccounts.list({ status: 'pending', limit: 50 });
	return { accounts };
};
