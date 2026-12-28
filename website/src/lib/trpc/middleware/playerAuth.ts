import { t } from '$lib/trpc/t';
import { TRPCError } from '@trpc/server';
import { resolvePlayer, type Player, type Resolved } from '$lib/server/player/resolve';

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

	const player: Player = { user: found.user, platform: found.platform, platformId: found.platformId };
	return next({ ctx: { ...ctx, player } });
});
