import { t } from '#lib/trpc/t.ts';
import { adminProcedure } from '#lib/trpc/middleware/auth.ts';
import { EventsDB } from '@girae/database/events';
import { z } from 'zod';

const id = z.number().int().positive();
const event = z.object({
	name: z.string().trim().min(1).max(64),
	emoji: z.string().trim().min(1).max(16),
	drawImageUrl: z.url({ protocol: /^https?$/ }).nullable(),
	startsAt: z.coerce.date(),
	endsAt: z.coerce.date()
});

export const eventsRouter = t.router({
	list: adminProcedure.query(() => EventsDB.list()),
	get: adminProcedure.input(z.object({ id })).query(async ({ input }) => (await EventsDB.get(input.id)) ?? null),
	create: adminProcedure.input(event).mutation(({ input }) => EventsDB.create(input)),
	update: adminProcedure.input(event.partial().extend({ id })).mutation(({ input: { id, ...changes } }) => EventsDB.update(id, changes)),
	end: adminProcedure.input(z.object({ id })).mutation(({ input }) => EventsDB.end(input.id)),
	link: adminProcedure
		.input(z.object({ id, appearsInId: id.nullable() }))
		.mutation(({ input }) => EventsDB.link(input.id, input.appearsInId))
});
