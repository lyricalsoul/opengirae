import { z } from 'zod';
import { TRPCError } from '@trpc/server';
import { t } from '#lib/trpc/t.ts';
import { playerProcedure } from '#lib/trpc/middleware/playerAuth.ts';
import { askCommandeer } from '@girae/common/queue/site';
import { PrestigeDB } from '@girae/database/prestige';
import { UPGRADE_IDS, UPGRADES, type UpgradeId } from '@girae/database/prestigeRules';
import { SettingsDB } from '@girae/database/settings';
import { prestigeShop } from '#lib/server/player/prestige.ts';
import { idInput, listInput } from './shelf';

const prestigeProcedure = playerProcedure.use(async ({ ctx, next }) => {
	if (!(await SettingsDB.isPrestigeEnabled())) throw new TRPCError({ code: 'FORBIDDEN' });
	return next({ ctx: { ...ctx, user: ctx.player.user } });
});

export const telegramPrestigeRouter = t.router({
	enabled: playerProcedure.query(() => SettingsDB.isPrestigeEnabled()),

	shop: prestigeProcedure.query(({ ctx }) => prestigeShop(ctx.user)),

	// commandeer does it, because the other accounts get a message. promised is what the player saw
	ascend: prestigeProcedure.input(z.object({ promised: z.number().int().positive().max(999_999) })).mutation(async ({ ctx, input }) => {
		const answer = await askCommandeer({ do: 'ascend', userId: ctx.user.id, promised: input.promised });
		if (!answer) throw new TRPCError({ code: 'INTERNAL_SERVER_ERROR', message: 'no_answer' });
		return answer;
	}),

	cancelAscension: prestigeProcedure.input(idInput).mutation(({ ctx, input }) => PrestigeDB.cancel(ctx.user.id, input.id)),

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
