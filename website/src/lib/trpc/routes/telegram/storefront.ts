import { z } from 'zod';
import { playerProcedure } from '#lib/trpc/middleware/playerAuth.ts';
import { t } from '#lib/trpc/t.ts';
import { StorefrontDB, StorefrontUnavailableError } from '@girae/database/storefront';
import { SettingsDB } from '@girae/database/settings';
import { EconomyDB } from '@girae/database/economy';
import { storefrontFor, storefrontPrice } from '#lib/server/player/store.ts';

export const telegramStorefrontRouter = t.router({
	list: playerProcedure.query(({ ctx }) => storefrontFor(ctx.player.user.id)),

	buy: playerProcedure
		.input(z.union([z.object({ cardId: z.number().int().positive() }).strict(), z.object({ entryId: z.number().int().positive() }).strict()]))
		.mutation(async ({ ctx, input }) => {
			const { user } = ctx.player;
			const unavailable = { ok: false as const, reason: 'unavailable' as const };
			if ('entryId' in input && !(await SettingsDB.isDiscotecaEnabled())) return unavailable;

			const [state, price, incomeRate] = await Promise.all([StorefrontDB.getState(), storefrontPrice(), EconomyDB.getIncomeInflationRate()]);
			try {
				return await StorefrontDB.buy(user.id, input, state.id, price, incomeRate);
			} catch (e) {
				if (e instanceof StorefrontUnavailableError) return unavailable;
				throw e;
			}
		}),
});
