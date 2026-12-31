import { z } from 'zod';
import { BlocksDB } from '@girae/database/blocks';
import { REPORT_REASONS } from '@girae/database/reportRules';
import { ReportsDB } from '@girae/database/reports';
import { playerProcedure } from '#lib/trpc/middleware/playerAuth.ts';
import { t } from '#lib/trpc/t.ts';
import { idInput } from './shelf';

export const telegramPlayersRouter = t.router({
	unblock: playerProcedure.input(idInput).mutation(async ({ ctx, input }) => void (await BlocksDB.unblock(ctx.player.user.id, input.id))),

	// `id` is of a message this player received. who wrote it comes from there
	report: playerProcedure.input(idInput.extend({ reason: z.enum(REPORT_REASONS), block: z.boolean() })).mutation(async ({ ctx, input }) => {
		const { id: userId } = ctx.player.user;
		const result = await ReportsDB.create(userId, input.id, input.reason);
		if (result === 'gone' || result === 'limit') return result;
		if (input.block) await BlocksDB.block(userId, result.reportedId);
		return 'sent' as const;
	}),
});
