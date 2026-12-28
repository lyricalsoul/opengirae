import type { RequestEvent } from '@sveltejs/kit';
import { readCredentials } from '$lib/server/player/request';

export async function createContext(event: RequestEvent) {
	return {
		session: event.locals.session,
		user: event.locals.user,
		...readCredentials(event),
	};
}

export type Context = Awaited<ReturnType<typeof createContext>>;
