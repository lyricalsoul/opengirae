import type { Handle } from '@sveltejs/kit';
import type { TRPCError } from '@trpc/server';
import { sequence } from '@sveltejs/kit/hooks';
import { building } from '$app/environment';
import { auth } from '$lib/server/auth';
import { getSessionCookie } from 'better-auth/cookies';
import { svelteKitHandler } from 'better-auth/svelte-kit';
import { createTRPCHandle } from 'trpc-sveltekit';
import { error as logError } from '@girae/common/logger';
import { handleActivityEntry } from '$lib/server/activity';
import { handleGuard } from '$lib/server/guard';
import { handleLocale } from '$lib/server/locale';
import { router } from '$lib/trpc/router';
import { createContext } from '$lib/trpc/context';

const handleBetterAuth: Handle = async ({ event, resolve }) => {
	// only staff have this cookie. better-auth waits for the staff sign-in server when it starts, and nobody else should wait with it
	const session = getSessionCookie(event.request) && (await auth.api.getSession({ headers: event.request.headers }));

	if (session) {
		event.locals.session = session.session;
		event.locals.user = session.user;
	}

	return svelteKitHandler({ event, resolve, auth, building });
};

// without the values: a query can have an email in it
const onError = ({ error, path }: { error: TRPCError; path?: string }) => {
	if (error.code !== 'INTERNAL_SERVER_ERROR' || !error.cause) return;
	const { cause } = error.cause as { cause?: { code?: unknown } };
	logError('trpc', `${path} failed: ${cause?.code ?? ''} ${error.message.split('\nparams:')[0]}`);
};

export const handle: Handle = sequence(handleGuard, handleActivityEntry, handleLocale, handleBetterAuth, createTRPCHandle({ router, createContext, onError }));
