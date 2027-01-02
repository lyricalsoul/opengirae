import { z } from 'zod';
import { TRPCError } from '@trpc/server';
import { t } from '#lib/trpc/t.ts';
import { playerProcedure } from '#lib/trpc/middleware/playerAuth.ts';
import { SettingsDB } from '@girae/database/settings';
import { MAX_ITEMS_PER_TRADE_SIDE } from '@girae/database/constants';
import { TradeBrowseDB } from '@girae/database/tradeBrowse';
import { TradeMarketDB } from '@girae/database/tradeMarket';
import { MAX_COPIES_PER_ITEM, MAX_LISTING_OPTIONS } from '@girae/database/tradeRules';

const id = z.number().int().positive().max(2_147_483_647);
const offset = z.number().int().nonnegative().max(100_000).default(0);
const itemIds = z.object({ cardId: id.nullable(), entryId: id.nullable() });
const isOneItem = (i: z.infer<typeof itemIds>) => (i.cardId === null) !== (i.entryId === null);
const side = z.array(itemIds.extend({ count: z.number().int().min(1).max(MAX_COPIES_PER_ITEM) }).refine(isOneItem)).max(MAX_ITEMS_PER_TRADE_SIDE);

const MARKET_PAGE = 10;
const OTHERS_WINDOW = 60;
const ITEMS_PAGE = 40;
const OFFERS_PAGE = 20;

const forbidden = () => new TRPCError({ code: 'FORBIDDEN', message: 'FORBIDDEN' });

const tradeProcedure = playerProcedure.use(async ({ ctx, next }) => {
	if (!(await SettingsDB.isTradeMarketEnabled())) throw forbidden();
	return next({ ctx: { ...ctx, user: ctx.player.user } });
});

const itemList = z.object({ list: z.enum(['mine', 'owned', 'theirs', 'wishlist', 'everything']), partnerId: id.optional(), onlyWished: z.boolean().optional(), onlyCards: z.boolean().optional(), query: z.string().trim().max(100).optional() });

async function listOf(mine: number, { list, partnerId, ...where }: z.infer<typeof itemList>) {
	if (partnerId !== undefined && !(await TradeBrowseDB.canTrade(mine, partnerId))) throw forbidden();
	if (list === 'theirs' && partnerId === undefined) throw new TRPCError({ code: 'BAD_REQUEST' });
	const source = list === 'everything' ? list : list === 'wishlist' ? { wishlist: mine } : list === 'owned' ? { owned: mine } : { troco: list === 'theirs' ? partnerId! : mine };
	// in my own list what counts is what the other player wants
	return { source, where: { ...where, wishedBy: list === 'mine' || list === 'owned' ? partnerId : mine } };
}

export const telegramTradesRouter = t.router({
	enabled: playerProcedure.query(() => SettingsDB.isTradeMarketEnabled()),

	home: tradeProcedure.query(async ({ ctx }) => {
		const [waiting, listings] = await Promise.all([TradeMarketDB.countWaiting(ctx.user.id), TradeMarketDB.getListings(ctx.user.id)]);
		return { waiting, listings: listings.length };
	}),

	// listings with something from my wishlist
	market: tradeProcedure.input(z.object({ offset })).query(({ ctx, input }) => TradeBrowseDB.getMarket(ctx.user.id, { limit: MARKET_PAGE, offset: input.offset })),

	// the other listings i could answer
	others: tradeProcedure.input(z.object({ before: id.optional() })).query(({ ctx, input }) => TradeBrowseDB.getOthers(ctx.user.id, { before: input.before, limit: OTHERS_WINDOW })),

	items: tradeProcedure
		.input(itemList.extend({ category: z.union([id, z.literal('discoteca')]).optional(), offset }))
		.query(async ({ ctx, input: { category, offset, ...input } }) => {
			const { source, where } = await listOf(ctx.user.id, input);
			return TradeBrowseDB.getItems(source, { ...where, category, limit: ITEMS_PAGE, offset });
		}),

	// what the list can be narrowed to
	categories: tradeProcedure.input(itemList).query(async ({ ctx, input }) => {
		const { source, where } = await listOf(ctx.user.id, input);
		return TradeBrowseDB.getItemCategories(source, where);
	}),

	whoHas: tradeProcedure
		.input(z.object({ item: itemIds.refine(isOneItem), offset }))
		.query(({ ctx, input }) => TradeBrowseDB.whoHas(ctx.user.id, input.item, { limit: OFFERS_PAGE, offset: input.offset })),

	trade: tradeProcedure
		.input(z.object({ partnerId: id.optional(), listingId: id.optional(), offerId: id.optional() }))
		.query(({ ctx, input }) => TradeBrowseDB.getTrade(ctx.user.id, input)),

	shelf: tradeProcedure.query(({ ctx }) => TradeBrowseDB.getShelf(ctx.user.id)),
	listings: tradeProcedure.query(({ ctx }) => TradeBrowseDB.getListings(ctx.user.id)),
	offers: tradeProcedure
		.input(z.object({ box: z.enum(['received', 'sent']), offset }))
		.query(({ ctx, input }) => TradeBrowseDB.getOffers(ctx.user.id, input.box, { limit: OFFERS_PAGE, offset: input.offset })),

	publish: tradeProcedure
		.input(z.object({ givesTroco: z.boolean(), wantsWishlist: z.boolean(), give: side, options: z.array(side).max(MAX_LISTING_OPTIONS) }))
		.mutation(async ({ ctx, input }) => {
			const result = await TradeMarketDB.publish(ctx.user.id, input);
			if (!result.ok) return result;
			// the listing is already up: if this fails, the daily check looks for matches again
			const matches = await TradeMarketDB.createMatches(result.listingId).catch((e) => {
				console.error('[trades] could not look for matches', e);
				return 0;
			});
			return { ...result, matches };
		}),

	close: tradeProcedure.input(z.object({ listingId: id })).mutation(({ ctx, input }) => TradeMarketDB.closeListing(ctx.user.id, input.listingId)),

	send: tradeProcedure
		.input(z.object({ toUserId: id, listingId: id.optional(), previousOfferId: id.optional(), given: side, picked: side }))
		.mutation(({ ctx, input }) => TradeMarketDB.sendOffer(ctx.user.id, input)),

	answer: tradeProcedure.input(z.object({ offerId: id, accept: z.boolean() })).mutation(async ({ ctx, input }) => {
		if (input.accept) return TradeMarketDB.acceptOffer(ctx.user.id, input.offerId);
		return (await TradeMarketDB.declineOffer(ctx.user.id, input.offerId)) ? { ok: true as const, sent: false } : { ok: false as const, reason: 'gone' as const };
	}),

	cancel: tradeProcedure.input(z.object({ offerId: id })).mutation(({ ctx, input }) => TradeMarketDB.cancelOffer(ctx.user.id, input.offerId)),
});
