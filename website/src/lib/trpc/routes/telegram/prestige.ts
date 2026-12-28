import { z } from 'zod';
import { TRPCError } from '@trpc/server';
import { t } from '$lib/trpc/t';
import { telegramProcedure } from '$lib/trpc/middleware/telegramAuth';
import { CardsDB } from '@girae/database/cards';
import { PrestigeDB, upgradeLevels } from '@girae/database/prestige';
import { UPGRADE_IDS, UPGRADES, type UpgradeId } from '@girae/database/prestigeRules';
import { VanitiesDB } from '@girae/database/vanities';
import { SettingsDB } from '@girae/database/settings';
import { idInput, listInput, me } from './shelf';

const prestigeProcedure = telegramProcedure.use(async ({ ctx, next }) => {
	if (!(await SettingsDB.isPrestigeEnabled())) throw new TRPCError({ code: 'FORBIDDEN' });
	return next({ ctx: { ...ctx, user: await me(ctx) } });
});

export const telegramPrestigeRouter = t.router({
	enabled: telegramProcedure.query(() => SettingsDB.isPrestigeEnabled()),

	shop: prestigeProcedure.query(async ({ ctx: { user } }) => {
		const [designs, owned, boosted] = await Promise.all([PrestigeDB.listDesigns(), VanitiesDB.getBoughtItemIds(user.id), user.boostedSubcategoryId ? CardsDB.getSubcategory(user.boostedSubcategoryId) : undefined]);
		return {
			prestige: user.prestige,
			maxDraws: user.maxDraws,
			levels: upgradeLevels(user),
			designs: designs.map(({ id, title, description, itemURL, prestigePrice }) => ({ id, title, description, itemURL, price: prestigePrice!, owned: owned.includes(id) })),
			boosted: boosted ? { id: boosted.id, name: boosted.name, imageUrl: boosted.imageUrl } : null,
		};
	}),

	// level is the one the player saw
	buy: prestigeProcedure
		.input(z.object({ id: z.enum(UPGRADE_IDS as [UpgradeId, ...UpgradeId[]]), level: z.number().int().min(0).max(Math.max(...Object.values(UPGRADES).map((u) => u.levels.length))) }))
		.mutation(({ ctx, input }) => PrestigeDB.buy(ctx.user.id, input.id, input.level)),

	// price is the one the player saw
	buyDesign: prestigeProcedure.input(idInput.extend({ price: z.number().int().positive() })).mutation(({ ctx, input }) => PrestigeDB.buyDesign(ctx.user.id, input.id, input.price)),

	collections: prestigeProcedure.input(listInput).query(({ input }) => PrestigeDB.listBoostable(input)),

	setCollection: prestigeProcedure.input(idInput).mutation(async ({ ctx, input }) => {
		const result = await PrestigeDB.setBoost(ctx.user.id, input.id);
		if (result !== 'ok') throw new TRPCError({ code: 'BAD_REQUEST', message: result });
		return { ok: true };
	}),
});
