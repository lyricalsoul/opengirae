import { error } from '@sveltejs/kit';
import { createCaller } from '#lib/trpc/router.ts';
import { createContext } from '#lib/trpc/context.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async (event) => {
	const id = Number(event.params.id);
	const found = Number.isSafeInteger(id) && id > 0 && id < 2 ** 31 ? await createCaller(await createContext(event)).events.get({ id }) : null;
	if (!found) error(404, 'Este evento não existe');
	return { event: found };
};
