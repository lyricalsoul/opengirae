import type { Context } from '#lib/trpc/context.ts';
import { initTRPC, type TRPCError } from '@trpc/server';

// what wasn't thrown on purpose has a cause, and its text can be a whole query with what was in it. hooks.server.ts logs it
export const hideUnexpected = <T extends { message: string }>({ shape, error }: { shape: T; error: TRPCError }): T =>
	error.code === 'INTERNAL_SERVER_ERROR' && error.cause ? { ...shape, message: 'internal' } : shape;

export const t = initTRPC.context<Context>().create({ errorFormatter: hideUnexpected });
