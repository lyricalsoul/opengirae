import { t } from '#lib/trpc/t.ts';
import { TRPCError } from '@trpc/server';
import { limiter } from '#lib/server/guard.ts';
import { resolvePlayer, type Player, type Resolved } from '#lib/server/player/resolve.ts';

// the app's gate reads `message` to know which screen to show
const CODES = {
	signed_out: 'UNAUTHORIZED',
	stale: 'UNAUTHORIZED',
	invalid: 'UNAUTHORIZED',
	expired: 'UNAUTHORIZED',
	never_played: 'NOT_FOUND',
	banned: 'FORBIDDEN',
} as const satisfies Record<Exclude<Resolved['state'], 'ready'>, TRPCError['code']>;

// every player route, on every platform. here and not in each route: the bot refuses every command from a banned player
export const playerProcedure = t.procedure.use(async ({ ctx, next }) => {
	const found = await resolvePlayer(ctx);
	if (found.state !== 'ready') throw new TRPCError({ code: CODES[found.state], message: found.state });

	ctx.playerId = found.user.id;
	const player: Player = { user: found.user, platform: found.platform, platformId: found.platformId };
	return next({ ctx: { ...ctx, player } });
});

// each picture is work for the generator, and the bot waits for the same one
const mayDraw = limiter(60, 60_000);
export const pictureProcedure = playerProcedure.use(({ ctx, next }) => {
	if (!mayDraw(ctx.player.user.id)) throw new TRPCError({ code: 'TOO_MANY_REQUESTS', message: 'slow_down' });
	return next({ ctx });
});
