import { t } from '#lib/trpc/t.ts';
import { z } from 'zod';
import { adminProcedure } from '#lib/trpc/middleware/auth.ts';
import { SettingsDB } from '@girae/database/settings';

export const settingsRouter = t.router({
	get: adminProcedure.query(() => SettingsDB.getState()),

	setDiscotecaEnabled: adminProcedure
		.input(z.object({ enabled: z.boolean() }))
		.mutation(({ input }) => SettingsDB.setDiscotecaEnabled(input.enabled)),

	setTradeMarketEnabled: adminProcedure
		.input(z.object({ enabled: z.boolean() }))
		.mutation(({ input }) => SettingsDB.setTradeMarketEnabled(input.enabled)),

	setPrestigeEnabled: adminProcedure
		.input(z.object({ enabled: z.boolean() }))
		.mutation(({ input }) => SettingsDB.setPrestigeEnabled(input.enabled)),

	setWebSignUpsEnabled: adminProcedure
		.input(z.object({ enabled: z.boolean() }))
		.mutation(({ input }) => SettingsDB.setWebSignUpsEnabled(input.enabled)),

	setChatEnabled: adminProcedure
		.input(z.object({ enabled: z.boolean() }))
		.mutation(({ input }) => SettingsDB.setChatEnabled(input.enabled)),

	setChatRoomsEnabled: adminProcedure
		.input(z.object({ enabled: z.boolean() }))
		.mutation(({ input }) => SettingsDB.setChatRoomsEnabled(input.enabled)),

	setLiveEnabled: adminProcedure
		.input(z.object({ enabled: z.boolean() }))
		.mutation(({ input }) => SettingsDB.setLiveEnabled(input.enabled)),
});
