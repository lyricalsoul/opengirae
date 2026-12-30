import { t } from '#lib/trpc/t.ts';
import { adminProcedure } from '#lib/trpc/middleware/auth.ts';
import { VanitiesDB } from '@girae/database/vanities';
import { z } from 'zod';

const storeItemType = z.enum(['background', 'sticker', 'profile']);

export const itemsRouter = t.router({
	list: adminProcedure.query(() => VanitiesDB.listAllStoreItems()),

	update: adminProcedure
		.input(
			z.object({
				id: z.number(),
				title: z.string().optional(),
				description: z.string().optional(),
				type: storeItemType.optional(),
				price: z.number().int().nonnegative().optional(),
				prestigePrice: z.number().int().positive().optional(),
				itemURL: z.string().optional(),
				isAvailable: z.boolean().optional(),
				isSearchable: z.boolean().optional()
			})
		)
		.mutation(({ input: { id, ...data } }) => VanitiesDB.updateStoreItem(id, data)),

	delete: adminProcedure.input(z.object({ id: z.number() })).mutation(({ input }) => VanitiesDB.deleteStoreItem(input.id))
});
