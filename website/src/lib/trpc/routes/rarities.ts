import { t } from '#lib/trpc/t.ts';
import { adminProcedure } from '#lib/trpc/middleware/auth.ts';
import { CardsDB } from '@girae/database/cards';
import { z } from 'zod';

export const raritiesRouter = t.router({
	list: adminProcedure.query(() => CardsDB.getRarities()),

	update: adminProcedure
		.input(
			z.object({
				id: z.number(),
				name: z.string().optional(),
				emoji: z.string().optional(),
				weight: z.number().int().nonnegative().optional(),
				cativeiroThreshold: z.number().int().nonnegative().optional()
			})
		)
		.mutation(({ input: { id, ...data } }) => CardsDB.updateRarity(id, data))
});
