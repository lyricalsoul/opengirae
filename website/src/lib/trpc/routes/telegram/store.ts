import { z } from 'zod';
import { pictureProcedure, playerProcedure } from '#lib/trpc/middleware/playerAuth.ts';
import { t } from '#lib/trpc/t.ts';
import { VanitiesDB } from '@girae/database/vanities';
import { GIRO_PACKAGE_TIERS } from '@girae/database/constants';
import { UsersDB } from '@girae/database/users';
import { EconomyDB } from '@girae/database/economy';
import { previewItem } from '@girae/common/ditto';
import { nextMidnightUTC, withInflatedPrices } from '#lib/server/player/store.ts';

const typeInput = z.enum(['background', 'sticker', 'profile']);
const pageInput = z.object({
	type: typeInput,
	query: z.string().max(100).optional(),
	limit: z.number().int().positive().max(100).optional(),
	offset: z.number().int().nonnegative().optional(),
});

export const telegramStoreRouter = t.router({
	popular: playerProcedure.input(pageInput).query(async ({ input }) =>
		withInflatedPrices(await VanitiesDB.listStoreItemsByPopularity(input.type, input))
	),

	recent: playerProcedure.input(pageInput).query(async ({ input }) =>
		withInflatedPrices(await VanitiesDB.listStoreItemsByRecency(input.type, input))
	),

	cheapest: playerProcedure.input(pageInput).query(async ({ input }) =>
		withInflatedPrices(await VanitiesDB.listStoreItemsByPrice(input.type, input))
	),

	search: playerProcedure.input(pageInput).query(async ({ input }) =>
		withInflatedPrices(await VanitiesDB.listStoreItemsByRecency(input.type, input))
	),

	ownedItemIds: playerProcedure.query(async ({ ctx }) => {
		const { user } = ctx.player;
		return VanitiesDB.getBoughtItemIds(user.id);
	}),

	equippedItemIds: playerProcedure.query(async ({ ctx }) => {
		const profileRow = await UsersDB.getUserProfileByPlatformAccount(ctx.player.platform, ctx.player.platformId);
		return UsersDB.getEquippedItemIds(profileRow?.user_profiles);
	}),

	balance: playerProcedure.query(async ({ ctx }) => {
		const { user } = ctx.player;
		return user.coins;
	}),

	preview: pictureProcedure
		.input(z.object({ itemId: z.number().int().positive() }))
		.query(({ ctx, input }) => previewItem(ctx.player.platform, ctx.player.platformId, input.itemId)),

	buy: playerProcedure
		.input(z.object({ itemId: z.number().int().positive() }))
		.mutation(async ({ ctx, input }) => {
			const { user } = ctx.player;
			return VanitiesDB.buyItem(user.id, input.itemId);
		}),

	equip: playerProcedure
		.input(z.object({ itemId: z.number().int().positive(), type: typeInput }))
		.mutation(async ({ ctx, input }) => {
			const { user } = ctx.player;
			return VanitiesDB.equipItem(user.id, input.type, input.itemId);
		}),

	giroTier: playerProcedure.query(async ({ ctx }) => {
		const { user } = ctx.player;
		const tier = GIRO_PACKAGE_TIERS[user.giroPackagesBoughtToday];
		const rate = tier ? await EconomyDB.getInflationRate() : 1;
		return {
			tierIndex: user.giroPackagesBoughtToday,
			exhausted: !tier,
			giros: tier?.giros ?? null,
			price: tier ? Math.round(tier.price * rate) : null,
			resetsAt: nextMidnightUTC().toISOString(),
		};
	}),

	// tierIndex is the pack the player saw. without it, another tab could make them pay for a dearer one
	buyGiroTier: playerProcedure.input(z.object({ tierIndex: z.number().int().nonnegative() }).optional()).mutation(async ({ ctx, input }) => {
		const { user } = ctx.player;
		if (input && input.tierIndex !== user.giroPackagesBoughtToday) return { ok: false as const, reason: 'race' as const };
		const tier = GIRO_PACKAGE_TIERS[user.giroPackagesBoughtToday];
		if (!tier) return { ok: false as const, reason: 'exhausted' as const };

		const rate = await EconomyDB.getInflationRate();
		const price = Math.round(tier.price * rate);

		const result = await UsersDB.buyGiroPackage(user.id, user.giroPackagesBoughtToday, price, tier.giros);
		if (!result.ok) {
			// read again: what the middleware loaded is from before the purchase was refused
			const fresh = (await UsersDB.getUserById(user.id))!;
			if (fresh.coins < price) return { ok: false as const, reason: 'insufficient_funds' as const };
			if (!GIRO_PACKAGE_TIERS[fresh.giroPackagesBoughtToday]) return { ok: false as const, reason: 'exhausted' as const };
			return { ok: false as const, reason: 'race' as const };
		}
		return { ok: true as const, giros: tier.giros, price };
	}),
});
