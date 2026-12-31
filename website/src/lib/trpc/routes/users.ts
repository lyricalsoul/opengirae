import { removePhoto } from '#lib/server/player/photo.ts';
import { t } from '#lib/trpc/t.ts';
import { adminProcedure } from '#lib/trpc/middleware/auth.ts';
import { UsersDB } from '@girae/database/users';
import { AuditDB } from '@girae/database/audit';
import { z } from 'zod';
import { banReasonInput } from './reports';

export const usersRouter = t.router({
	list: adminProcedure
		.input(
			z.object({
				limit: z.number().min(1).max(200).default(50),
				offset: z.number().min(0).default(0),
				query: z.string().optional(),
				sortField: z.enum(['displayName', 'coins', 'usedDraws', 'isBanned', 'isAdmin']).optional(),
				sortDir: z.enum(['asc', 'desc']).optional()
			})
		)
		.query(({ input }) => UsersDB.listUsers(input)),

	// read-only - reverting only happens via the /doacaocancelar bot command.
	donationHistory: adminProcedure
		.input(
			z.object({
				userId: z.number(),
				limit: z.number().min(1).max(100).default(20),
				offset: z.number().min(0).default(0)
			})
		)
		.query(({ input }) => AuditDB.getDonationHistory(input.userId, input)),

	setBanned: adminProcedure
		.input(z.discriminatedUnion('isBanned', [
			z.object({ userId: z.number(), isBanned: z.literal(true), banMessage: banReasonInput }),
			z.object({ userId: z.number(), isBanned: z.literal(false) }),
		]))
		.mutation(({ input }) => UsersDB.setBanned(input.userId, input.isBanned, input.isBanned ? input.banMessage : undefined)),

	// the one they uploaded. false: there was none
	removePhoto: adminProcedure.input(z.object({ userId: z.number().int().positive() })).mutation(({ input }) => removePhoto(input.userId)),

	setIsAdmin: adminProcedure
		.input(z.object({ userId: z.number(), isAdmin: z.boolean() }))
		.mutation(({ input }) => UsersDB.setIsAdmin(input.userId, input.isAdmin))
});
