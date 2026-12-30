import { t } from '#lib/trpc/t.ts';
import { z } from 'zod';
import { adminProcedure } from '#lib/trpc/middleware/auth.ts';
import { EconomyDB } from '@girae/database/economy';
import { riskOf } from '@girae/database/webAccountRules';
import { WebAccountsDB } from '@girae/database/webAccounts';

const byId = z.object({ id: z.uuid() });
const PAGE = { limit: z.number().int().min(1).max(100).default(50), offset: z.number().int().min(0).default(0) };

// the staff's login has no player behind it, so the audit log of the bot has nobody to point at
const nameOf = (ctx: { user?: { email?: string; name?: string } }) => ctx.user?.email ?? ctx.user?.name ?? 'staff';

export const webAccountsRouter = t.router({
	list: adminProcedure.input(z.object({ status: z.enum(['pending', 'approved', 'rejected']), ...PAGE })).query(async ({ input }) => {
		const { rows, total } = await WebAccountsDB.list(input);
		return { total, rows: rows.map((row) => ({ ...row, risk: riskOf(row.matches) })) };
	}),

	related: adminProcedure.input(byId).query(({ input }) => WebAccountsDB.related(input.id)),

	approve: adminProcedure.input(byId).mutation(async ({ ctx, input }) => {
		// read before the transaction, see "Database layer conventions" in 03-commands.md
		const rate = await EconomyDB.getIncomeInflationRate();
		return WebAccountsDB.approve(input.id, nameOf(ctx), rate);
	}),

	// the ones with nothing to look at. what the page showed may be old, so each is looked at again
	approveClear: adminProcedure.input(z.object({ ids: z.array(z.uuid()).min(1).max(100) })).mutation(async ({ ctx, input }) => {
		const rate = await EconomyDB.getIncomeInflationRate();
		const clear = new Set(await WebAccountsDB.clearOf(input.ids));
		const approved: string[] = [];
		for (const id of input.ids) if (clear.has(id) && (await WebAccountsDB.approve(id, nameOf(ctx), rate)).ok) approved.push(id);
		return { approved };
	}),

	reject: adminProcedure.input(byId).mutation(({ ctx, input }) => WebAccountsDB.reject(input.id, nameOf(ctx))),

	// someone asked for their data to be deleted
	forget: adminProcedure.input(byId).mutation(({ input }) => WebAccountsDB.forget(input.id))
});
