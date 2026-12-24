import { z } from 'zod';
import { telegramProcedure, requireUser } from '$lib/trpc/middleware/telegramAuth';
import { t } from '$lib/trpc/t';
import { CardsDB } from '@girae/database/cards';
import { WantedDB } from '@girae/database/wanted';

export const telegramWantedRouter = t.router({
	get: telegramProcedure.query(async ({ ctx }) => {
		const user = await requireUser(ctx.tgUser.id.toString());
		const wanted = await WantedDB.getOpen(user.id);
		const card = wanted && (await CardsDB.getCardWithDetails(wanted.cardId));
		if (!card) return null;
		const { id, reward, endsAt, owned, claimed, funded } = wanted;
		return { id, reward, endsAt: endsAt.toISOString(), owned, claimed, funded, card };
	}),

	handIn: telegramProcedure
		.input(z.object({ wantedId: z.number().int().positive() }))
		.mutation(async ({ ctx, input }) => {
			const user = await requireUser(ctx.tgUser.id.toString());
			return WantedDB.handIn(user.id, input.wantedId);
		}),
});
