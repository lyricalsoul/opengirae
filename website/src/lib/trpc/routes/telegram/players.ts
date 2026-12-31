import { z } from 'zod';
import { BlocksDB } from '@girae/database/blocks';
import { MIN_PIX_COINS } from '@girae/database/constants';
import { hasLink, MAX_KINDS_PER_GIFT, MAX_MESSAGE, REPORT_REASONS } from '@girae/database/reportRules';
import { ReportsDB } from '@girae/database/reports';
import { TradeBrowseDB } from '@girae/database/tradeBrowse';
import { UsersDB } from '@girae/database/users';
import { askCommandeer } from '@girae/common/queue/site';
import { playerProcedure } from '#lib/trpc/middleware/playerAuth.ts';
import { t } from '#lib/trpc/t.ts';
import { idInput } from './shelf';

const CARDS_PAGE = 40;
const id = z.number().int().positive().max(2_147_483_647);
// without the marks that turn text around, which can hide what it says
const text = z.string().max(1000).transform((s) => s.replace(/[\u202a-\u202e\u2066-\u2069]/g, '').replace(/\s+/g, ' ').trim()).pipe(z.string().max(MAX_MESSAGE).refine((s) => !hasLink(s))).optional();
const gift = z.union([
	z.strictObject({ coins: id.min(MIN_PIX_COINS) }),
	z.strictObject({ cards: z.array(z.tuple([id, z.number().int().min(1).max(100_000)])).min(1).max(MAX_KINDS_PER_GIFT).refine((cards) => new Set(cards.map(([card]) => card)).size === cards.length) }),
]);

export const telegramPlayersRouter = t.router({
	unblock: playerProcedure.input(idInput).mutation(async ({ ctx, input }) => void (await BlocksDB.unblock(ctx.player.user.id, input.id))),

	// my cards, for a gift to this player. undefined: they can't be given anything
	cards: playerProcedure.input(z.object({ id, list: z.enum(['wished', 'repeated', 'all']), query: z.string().trim().max(100).optional(), offset: z.number().int().nonnegative().max(100_000) })).query(async ({ ctx, input }) => {
		const { id: userId } = ctx.player.user;
		if (!(await UsersDB.getVisible(userId, input.id))) return { rows: [], total: 0 };
		return TradeBrowseDB.getItems({ owned: userId }, { wishedBy: input.id, onlyWished: input.list === 'wished', onlyRepeated: input.list === 'repeated', onlyCards: true, query: input.query, limit: CARDS_PAGE, offset: input.offset });
	}),

	// undefined: no answer, so it may have gone or not
	gift: playerProcedure.input(z.object({ id, gift, text })).mutation(({ ctx, input }) => askCommandeer({ do: 'gift', userId: ctx.player.user.id, toUserId: input.id, gift: input.gift, text: input.text || undefined })),

	giveReputation: playerProcedure.input(z.object({ id })).mutation(async ({ ctx, input }) => {
		const { id: userId } = ctx.player.user;
		return !!(await UsersDB.getVisible(userId, input.id)) && UsersDB.giveReputation(userId, input.id);
	}),

	// only someone whose page opens, so the answer never says who exists
	block: playerProcedure.input(z.object({ id })).mutation(async ({ ctx, input }) => {
		const { id: userId } = ctx.player.user;
		return !!(await UsersDB.getVisible(userId, input.id)) && BlocksDB.block(userId, input.id);
	}),

	reportPlayer: playerProcedure.input(z.object({ id, reason: z.enum(REPORT_REASONS), block: z.boolean() })).mutation(async ({ ctx, input }) => {
		const { id: userId } = ctx.player.user;
		if (!(await UsersDB.getVisible(userId, input.id))) return 'gone' as const;
		const result = await ReportsDB.createAboutPlayer(userId, input.id, input.reason);
		if (result === 'sent' && input.block) await BlocksDB.block(userId, input.id);
		return result;
	}),

	// `id` is of a message this player received. who wrote it comes from there
	report: playerProcedure.input(idInput.extend({ reason: z.enum(REPORT_REASONS), block: z.boolean() })).mutation(async ({ ctx, input }) => {
		const { id: userId } = ctx.player.user;
		const result = await ReportsDB.create(userId, input.id, input.reason);
		if (result === 'gone' || result === 'limit') return result;
		if (input.block) await BlocksDB.block(userId, result.reportedId);
		return 'sent' as const;
	}),
});
