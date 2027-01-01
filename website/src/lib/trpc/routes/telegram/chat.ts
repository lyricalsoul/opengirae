import { z } from 'zod';
import { BlocksDB } from '@girae/database/blocks';
import { ChatDB } from '@girae/database/chat';
import { CHAT_FROM } from '@girae/database/chatRules';
import { REPORT_REASONS } from '@girae/database/reportRules';
import { ReportsDB } from '@girae/database/reports';
import { UsersDB } from '@girae/database/users';
import { conversationsOf, readRoom } from '#lib/server/player/chat.ts';
import { playerProcedure } from '#lib/trpc/middleware/playerAuth.ts';
import { t } from '#lib/trpc/t.ts';

const id = z.number().int().positive().max(2_147_483_647);
const offset = z.number().int().nonnegative().max(100_000).default(0);

// reading, and what isn't a message. messages go through the live service, which is what limits how fast
export const telegramChatRouter = t.router({
	conversations: playerProcedure.input(z.object({ asking: z.boolean(), offset })).query(({ ctx, input }) => conversationsOf(ctx.player.user.id, input.asking, input.offset)),

	// null: not a room this player can read. `mine`: how many this player has of each card someone wants
	messages: playerProcedure.input(z.object({ room: id, before: id.optional() })).query(({ ctx, input }) => readRoom(ctx.player.user.id, input.room, input.before)),

	// null for whoever can't be written to, without saying why
	open: playerProcedure.input(z.object({ id })).mutation(({ ctx, input }) => ChatDB.open(ctx.player.user.id, input.id)),
	answer: playerProcedure.input(z.object({ room: id, accept: z.boolean() })).mutation(({ ctx, input }) => ChatDB.answer(ctx.player.user.id, input.room, input.accept)),
	setFrom: playerProcedure.input(z.object({ from: z.enum(CHAT_FROM) })).mutation(({ ctx, input }) => UsersDB.setChatFrom(ctx.player.user.id, input.from)),

	block: playerProcedure.input(z.object({ room: id, id })).mutation(async ({ ctx, input }) => {
		const { id: userId } = ctx.player.user;
		return (await ChatDB.isThere(userId, input.room, input.id)) && BlocksDB.block(userId, input.id);
	}),

	// who wrote it comes from the message
	report: playerProcedure.input(z.object({ id, reason: z.enum(REPORT_REASONS), block: z.boolean() })).mutation(async ({ ctx, input }) => {
		const { id: userId } = ctx.player.user;
		const made = await ReportsDB.createAboutChat(userId, input.id, input.reason);
		if (made === 'gone') return made;
		if (input.block) await BlocksDB.block(userId, made.reportedId);
		return made.result;
	}),
});
