import type { Handle, HandleServerError } from '@sveltejs/kit/hooks';
import type { TRPCError } from '@trpc/server';
import { sequence } from '@sveltejs/kit/hooks';
import { building } from '$app/env';
import { TOMBO_SERVER_URL } from '$app/env/private';
import { auth } from '#lib/server/auth.ts';
import { getSessionCookie } from 'better-auth/cookies';
import { svelteKitHandler } from 'better-auth/svelte-kit';
import { fetchRequestHandler } from '@trpc/server/adapters/fetch';
import { error as logError } from '@girae/common/logger';
import { handleActivityEntry } from '#lib/server/activity.ts';
import { handleGuard } from '#lib/server/guard.ts';
import { handleLocale } from '#lib/server/locale.ts';
import { clean } from '#lib/errors/clean.ts';
import { ids } from '#lib/errors/ids.ts';
import { reportTo } from '#lib/errors/report.ts';
import { router } from '#lib/trpc/router.ts';
import { createContext, type Context } from '#lib/trpc/context.ts';

const report = reportTo(TOMBO_SERVER_URL);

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
const onError = ({ error, path, input, ctx }: { error: TRPCError; path?: string; input?: unknown; ctx?: Context }) => {
	if (error.code !== 'INTERNAL_SERVER_ERROR' || !error.cause) return;
	const { message, stack, code } = clean(error.cause);
	logError('trpc', `${path} failed: ${code ?? ''} ${message}`);
	report?.({ message, stack }, { where: `trpc ${path}`, user: ctx?.playerId, context: { code, ...ids(input) } });
};

const handleTRPC: Handle = ({ event, resolve }) =>
	event.url.pathname.startsWith('/trpc/')
		? fetchRequestHandler({ endpoint: '/trpc', req: event.request, router, createContext: () => createContext(event), onError })
		: resolve(event);

export const handleError: HandleServerError = ({ error, kind, event }) => {
	if (kind !== 'unknown') return;
	const { message, stack, code } = clean(error);
	const where = `${event.request.method} ${event.route.id ?? ''}`;
	logError('site', `${where} failed: ${code ?? ''} ${message}\n${stack}`);
	report?.({ message, stack }, { where, context: { code, ...ids(event.params) } });
};

export const handle: Handle = sequence(handleGuard, handleActivityEntry, handleLocale, handleBetterAuth, handleTRPC);
