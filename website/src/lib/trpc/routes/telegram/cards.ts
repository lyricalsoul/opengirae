import { z } from 'zod';
import { TRPCError } from '@trpc/server';
import { telegramProcedure } from '$lib/trpc/middleware/telegramAuth';
import { t } from '$lib/trpc/t';
import { CardsDB } from '@girae/database/cards';
import { isUnrevealed } from '@girae/database/eventRules';
import { UsersDB } from '@girae/database/users';
import { groupInput, idInput, listInput, me, resolveViewSubject, shelfProcedures, viewingInput } from './shelf';

const category = z.object({ categoryId: z.number().int().positive().optional() });

export const telegramCardsRouter = t.router({
	...shelfProcedures({
		sell: CardsDB.discardUserCards,
		owns: CardsDB.hasUserCard,
		isFavorite: (user, id) => user.favoriteCardId === id,
		isTradable: CardsDB.isCardTradable,
		setTradable: CardsDB.setCardTradable,
		isOnWishlist: CardsDB.isOnWishlist,
		addToWishlist: CardsDB.addToWishlist,
		removeFromWishlist: CardsDB.removeFromWishlist,
		reorderWishlist: CardsDB.reorderWishlist,
		isOnGoals: CardsDB.isOnGoals,
		addToGoals: CardsDB.addToGoals,
		removeFromGoals: CardsDB.removeFromGoals,
	}),

	targetInfo: telegramProcedure
		.input(z.object({ targetUserId: z.number().int().positive() }))
		.query(async ({ ctx, input }) => {
			const user = await me(ctx);
			const target = await UsersDB.getUserById(input.targetUserId);
			if (!target) throw new TRPCError({ code: 'NOT_FOUND' });
			return {
				displayName: target.displayName,
				isSelf: target.id === user.id,
				viewable: UsersDB.isViewable(user.id, target),
			};
		}),

	bySubcategory: telegramProcedure.input(viewingInput.extend(category.shape)).query(async ({ ctx, input }) => {
		const { targetUserId, ...opts } = input;
		const subject = await resolveViewSubject(ctx, targetUserId);
		return CardsDB.getUserOwnedCardsBySubcategory(subject.id, opts);
	}),

	overview: telegramProcedure
		.input(listInput.extend(category.shape).extend({
			sortBy: z.enum(['default', 'closest']).optional(),
			completionFilter: z.enum(['all', 'incomplete', 'completed']).optional(),
		}))
		.query(async ({ ctx, input }) => {
			const user = await me(ctx);
			return CardsDB.getUserCollectionProgress(user.id, input);
		}),

	collectionStats: telegramProcedure.input(category).query(async ({ ctx, input }) => {
		const user = await me(ctx);
		return CardsDB.getUserCollectionStats(user.id, input.categoryId);
	}),

	// what they picked with /idioma, null when the app should follow telegram
	myLanguage: telegramProcedure.query(async ({ ctx }) => {
		const user = await UsersDB.getUserByPlatformAccount('telegram', ctx.tgUser.id.toString());
		return user?.language ?? null;
	}),

	myDisplayName: telegramProcedure.query(async ({ ctx }) => {
		const user = await me(ctx);
		return user.displayName;
	}),

	setFavorite: telegramProcedure
		.input(idInput)
		.mutation(async ({ ctx, input }) => {
			const user = await me(ctx);
			if (!(await CardsDB.hasUserCard(user.id, input.id))) {
				throw new TRPCError({ code: 'BAD_REQUEST', message: 'not_owned' });
			}
			await UsersDB.setFavoriteCard(user.id, input.id);
			return { ok: true };
		}),

	groupItems: telegramProcedure
		.input(groupInput)
		.query(async ({ ctx, input }) => {
			const { id: subcategoryId, targetUserId, ownedFilter, limit = 20, offset = 0 } = input;
			const subject = await resolveViewSubject(ctx, targetUserId);
			const [stats, rows] = await Promise.all([
				CardsDB.getSubcategoryStats(subcategoryId, subject.id, { ownedFilter }),
				CardsDB.getCardsInSubcategoryForUserFiltered(subcategoryId, subject.id, { ownedFilter, limit, offset }),
			]);
			return { rows, total: stats.filteredTotal, ownedCount: stats.owned, missingCount: stats.total - stats.owned };
		}),

	wishlist: telegramProcedure.input(viewingInput.extend(category.shape).extend({ owned: z.boolean().optional() })).query(async ({ ctx, input }) => {
		const { targetUserId, ...opts } = input;
		const subject = await resolveViewSubject(ctx, targetUserId);
		return CardsDB.getWishlist(subject.id, opts);
	}),

	// what each list can be narrowed to
	categories: telegramProcedure
		.input(z.object({ of: z.enum(['owned', 'wishlist', 'all']), targetUserId: z.number().int().positive().optional() }))
		.query(async ({ ctx, input }) => {
			if (input.of === 'all') return (await CardsDB.getCategories()).filter((c) => !c.isHidden && !isUnrevealed(c)).map(({ id, name, emoji }) => ({ id, name, emoji }));
			const subject = await resolveViewSubject(ctx, input.targetUserId);
			if (input.of === 'owned') return CardsDB.getOwnedCategories(subject.id);
			const rows = await CardsDB.getWishlistCategories(subject.id);
			return rows.flatMap((c) => (c.categoryId === null ? [] : { id: c.categoryId, name: c.categoryName!, emoji: c.categoryEmoji! })).sort((a, b) => a.id - b.id);
		}),

	search: telegramProcedure.input(listInput.extend(category.shape)).query(async ({ input }) => {
		return CardsDB.searchAllCardsPaginated(input);
	}),
});
