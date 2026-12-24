import { z } from 'zod';
import { telegramProcedure } from '$lib/trpc/middleware/telegramAuth';
import { t } from '$lib/trpc/t';
import { StorefrontDB, StorefrontUnavailableError } from '@girae/database/storefront';
import { CardsDB } from '@girae/database/cards';
import { DiscotecaDB } from '@girae/database/discoteca';
import { SettingsDB } from '@girae/database/settings';
import { db } from '@girae/database/index';
import { storefrontPurchases } from '@girae/database/schemas/storefront';
import { and, eq } from 'drizzle-orm';
import { EconomyDB } from '@girae/database/economy';
import { me } from './shelf';
import { nextRefreshUTC } from './storefrontReset';

const STOREFRONT_BASE_PRICE = 30000;
const currentPrice = async () => Math.round(STOREFRONT_BASE_PRICE * (await EconomyDB.getInflationRate()));

export const telegramStorefrontRouter = t.router({
	list: telegramProcedure.query(async ({ ctx }) => {
		const [user, state, price, hasDiscoteca] = await Promise.all([me(ctx), StorefrontDB.getState(), currentPrice(), SettingsDB.isDiscotecaEnabled()]);
		const [cards, entries, bought] = await Promise.all([
			CardsDB.getCardsWithDetailsByIds(state.cardIds),
			hasDiscoteca ? DiscotecaDB.getEntriesByIds(state.entryIds) : [],
			db
				.select({ cardId: storefrontPurchases.cardId, entryId: storefrontPurchases.entryId })
				.from(storefrontPurchases)
				.where(and(eq(storefrontPurchases.userId, user.id), eq(storefrontPurchases.storefrontId, state.id))),
		]);

		return {
			cards: cards.map((card) => ({ ...card, price, alreadyBought: bought.some((b) => b.cardId === card.id) })),
			entries: entries.map(({ artworkUrl, ...entry }) => ({ ...entry, imageUrl: artworkUrl, price, alreadyBought: bought.some((b) => b.entryId === entry.id) })),
			resetsAt: nextRefreshUTC().toISOString(),
		};
	}),

	buy: telegramProcedure
		.input(z.union([z.object({ cardId: z.number().int().positive() }).strict(), z.object({ entryId: z.number().int().positive() }).strict()]))
		.mutation(async ({ ctx, input }) => {
			const user = await me(ctx);
			const unavailable = { ok: false as const, reason: 'unavailable' as const };
			if ('entryId' in input && !(await SettingsDB.isDiscotecaEnabled())) return unavailable;

			const [state, price, incomeRate] = await Promise.all([StorefrontDB.getState(), currentPrice(), EconomyDB.getIncomeInflationRate()]);
			try {
				return await StorefrontDB.buy(user.id, input, state.id, price, incomeRate);
			} catch (e) {
				if (e instanceof StorefrontUnavailableError) return unavailable;
				throw e;
			}
		}),
});
