import { z } from 'zod';
import { playerProcedure } from '#lib/trpc/middleware/playerAuth.ts';
import { t } from '#lib/trpc/t.ts';
import { CardsDB } from '@girae/database/cards';
import { WantedDB, daysLeft } from '@girae/database/wanted';

export const telegramWantedRouter = t.router({
	get: playerProcedure.query(async ({ ctx }) => {
		const { user } = ctx.player;
		const wanted = await WantedDB.getOpen(user.id);
		const card = wanted && (await CardsDB.getCardWithDetails(wanted.cardId));
		if (!card) return null;
		const { id, reward, endsAt, refusal } = wanted;
		return { id, reward, days: daysLeft(endsAt), refusal, card };
	}),

	handIn: playerProcedure
		.input(z.object({ wantedId: z.number().int().positive() }))
		.mutation(async ({ ctx, input }) => {
			const { user } = ctx.player;
			return WantedDB.handIn(user.id, input.wantedId);
		}),
});
