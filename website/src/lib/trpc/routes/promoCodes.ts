import { t } from '#lib/trpc/t.ts';
import { z } from 'zod';
import { adminProcedure } from '#lib/trpc/middleware/auth.ts';
import { PromoDB } from '@girae/database/promo';
import { PromoRewardType } from '@girae/database/schemas/promo';

let cachedBotUsername: string | null = null;
async function getBotUsername(): Promise<string> {
	if (cachedBotUsername) return cachedBotUsername;
	try {
		const res = await fetch(`https://api.telegram.org/bot${process.env.TELEGRAM_TOKEN}/getMe`, { signal: AbortSignal.timeout(5000) });
		const json = await res.json();
		cachedBotUsername = json.result.username;
		return cachedBotUsername!;
	} catch {
		return 'GiraeBot';
	}
}

export const promoCodesRouter = t.router({
	list: adminProcedure.query(async () => {
		const [codes, botUsername] = await Promise.all([PromoDB.listPromoCodes(), getBotUsername()]);
		return { codes, botUsername };
	}),

	create: adminProcedure
		.input(z.object({
			rewards: z.partialRecord(z.enum(PromoRewardType), z.number().int().positive()).refine((r) => Object.keys(r).length > 0, 'Escolha uma recompensa'),
			expiresAt: z.iso.datetime(),
			maxUses: z.number().int().positive().nullable().optional()
		}))
		.mutation(async ({ input }) => {
			const { code } = await PromoDB.createPromoCode({ ...input, expiresAt: new Date(input.expiresAt) });
			return { code, botUsername: await getBotUsername() };
		}),

	delete: adminProcedure
		.input(z.object({ id: z.number() }))
		.mutation(async ({ input }) => {
			await PromoDB.deletePromoCode(input.id);
			return true;
		}),
});
