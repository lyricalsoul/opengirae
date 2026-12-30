import { z } from 'zod';
import { t } from '#lib/trpc/t.ts';
import { playerProcedure } from '#lib/trpc/middleware/playerAuth.ts';
import { daily, play } from '#lib/server/player/draws.ts';

const id = z.number().int();

export const telegramDrawsRouter = t.router({
	start: playerProcedure.input(z.object({ categoryId: id })).mutation(({ ctx, input }) => play(ctx.player.user.id, { do: 'start', userId: ctx.player.user.id, categoryId: input.categoryId })),

	choose: playerProcedure
		.input(z.object({ drawId: z.string().max(100), collectionId: id }))
		.mutation(({ ctx, input }) => play(ctx.player.user.id, { do: 'choose', userId: ctx.player.user.id, drawId: input.drawId, collectionId: input.collectionId })),

	many: playerProcedure
		.input(z.object({ quantity: id.positive().max(1000), where: z.union([z.enum(['favorites', 'any']), z.object({ categoryId: id })]) }))
		.mutation(({ ctx, input }) => play(ctx.player.user.id, { do: 'many', userId: ctx.player.user.id, quantity: input.quantity, where: input.where })),

	daily: playerProcedure.mutation(({ ctx }) => daily(ctx.player.user)),
});
