import type { RequestEvent } from '@sveltejs/kit';
import { readCredentials } from '#lib/server/player/request.ts';

export async function createContext(event: RequestEvent) {
	return {
		session: event.locals.session,
		user: event.locals.user,
		...readCredentials(event),
		// playerProcedure writes it here, for an error to say who it happened to
		playerId: undefined as number | undefined,
	};
}

export type Context = Awaited<ReturnType<typeof createContext>>;
