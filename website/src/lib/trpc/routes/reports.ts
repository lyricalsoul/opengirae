import { z } from 'zod';
import { MAX_BAN_REASON, MUTE_DAYS } from '@girae/database/reportRules';
import { ReportsDB } from '@girae/database/reports';
import { adminProcedure } from '#lib/trpc/middleware/auth.ts';
import { t } from '#lib/trpc/t.ts';

const id = z.number().int().positive();
export const banReasonInput = z.string().trim().min(1).max(MAX_BAN_REASON);

export const reportsRouter = t.router({
	list: adminProcedure
		.input(z.object({ open: z.boolean(), limit: z.number().int().min(1).max(100).default(50), offset: z.number().int().min(0).default(0) }))
		.query(({ input }) => ReportsDB.list(input)),

	// `withId`: whose messages with them to show, among who reported
	detail: adminProcedure.input(z.object({ id, withId: id.optional() })).query(({ input }) => ReportsDB.detail(input.id, input.withId)),

	decide: adminProcedure
		.input(z.object({
			id, upTo: id,
			decision: z.discriminatedUnion('action', [
				z.object({ action: z.literal('ignore') }),
				z.object({ action: z.literal('mute'), days: z.union([z.literal(MUTE_DAYS[0]), z.literal(MUTE_DAYS[1]), z.literal(MUTE_DAYS[2])]) }),
				z.object({ action: z.literal('ban'), reason: banReasonInput }),
			]),
		}))
		.mutation(({ ctx, input }) => ReportsDB.decide(input.id, input.decision, input.upTo, ctx.user?.name ?? 'staff')),

	unmute: adminProcedure.input(z.object({ id })).mutation(({ input }) => ReportsDB.unmute(input.id)),
});
