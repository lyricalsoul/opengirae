import { z } from 'zod';
import { ChatDB } from '@girae/database/chat';
import { adminProcedure } from '#lib/trpc/middleware/auth.ts';
import { t } from '#lib/trpc/t.ts';

const id = z.number().int().positive();

// the staff's side. private conversations are only seen in a report
export const chatRouter = t.router({
	rooms: adminProcedure.query(() => ChatDB.allRooms()),
	setClosed: adminProcedure.input(z.object({ id, isClosed: z.boolean() })).mutation(({ input }) => ChatDB.setClosed(input.id, input.isClosed)),
	takeDown: adminProcedure.input(z.object({ id })).mutation(({ input }) => ChatDB.takeDown(input.id)),
});
