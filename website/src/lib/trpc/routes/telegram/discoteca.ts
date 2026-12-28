import { z } from 'zod';
import { telegramProcedure } from '$lib/trpc/middleware/telegramAuth';
import { t } from '$lib/trpc/t';
import { DiscotecaDB } from '@girae/database/discoteca';
import { SettingsDB } from '@girae/database/settings';
import { groupInput, idInput, listInput, me, resolveViewSubject, shelfProcedures, viewingInput } from './shelf';

const PAGE_SIZE = 20;

export const telegramDiscotecaRouter = t.router({
	...shelfProcedures({
		sell: DiscotecaDB.sellUserDiscoteca,
		owns: DiscotecaDB.getUserDiscoteca,
		isFavorite: (user, id) => DiscotecaDB.isFavorite(user.id, id),
		isTradable: DiscotecaDB.isEntryTradable,
		setTradable: DiscotecaDB.setEntryTradable,
		isOnWishlist: DiscotecaDB.isOnWishlist,
		addToWishlist: DiscotecaDB.addToWishlist,
		removeFromWishlist: DiscotecaDB.removeFromWishlist,
		reorderWishlist: DiscotecaDB.reorderWishlist,
		isOnGoals: async (userId, id) => (await DiscotecaDB.getGoalIds(userId)).includes(id),
		addToGoals: DiscotecaDB.addToGoals,
		removeFromGoals: DiscotecaDB.removeFromGoals,
	}),

	enabled: telegramProcedure.query(() => SettingsDB.isDiscotecaEnabled()),

	owned: telegramProcedure.input(viewingInput.extend({ type: z.enum(['album', 'single']) })).query(async ({ ctx, input }) => {
		const { targetUserId, type, query, limit = PAGE_SIZE, offset = 0 } = input;
		const subject = await resolveViewSubject(ctx, targetUserId);
		const { rows, filteredTotal } = await DiscotecaDB.getEntriesByType(type, subject.id, limit, offset, { ownedFilter: 'owned', query });
		return { rows, total: filteredTotal };
	}),

	wishlist: telegramProcedure.input(viewingInput.omit({ query: true }).extend({ owned: z.boolean().optional() })).query(async ({ ctx, input }) => {
		const { targetUserId, ...opts } = input;
		const subject = await resolveViewSubject(ctx, targetUserId);
		return DiscotecaDB.getWishlist(subject.id, opts);
	}),

	search: telegramProcedure.input(listInput).query(async ({ ctx, input }) => {
		const { query = '', limit = PAGE_SIZE, offset = 0 } = input;
		const { rows, filteredTotal } = await DiscotecaDB.searchEntriesPage((await me(ctx)).id, query, limit, offset);
		return { rows, total: filteredTotal };
	}),

	genres: telegramProcedure.input(listInput).query(async ({ ctx, input }) => DiscotecaDB.getGenreProgress((await me(ctx)).id, input)),
	artists: telegramProcedure.input(listInput).query(async ({ ctx, input }) => DiscotecaDB.getArtistProgress((await me(ctx)).id, input)),

	groupItems: telegramProcedure.input(groupInput.extend({ by: z.enum(['genre', 'artist']) })).query(async ({ ctx, input }) => {
		const { by, id, targetUserId, ownedFilter, limit = PAGE_SIZE, offset = 0 } = input;
		const subject = await resolveViewSubject(ctx, targetUserId);
		const page = by === 'genre' ? DiscotecaDB.getEntriesForGenre : DiscotecaDB.getArtistEntriesPage;
		const { rows, total, owned, filteredTotal } = await page(id, subject.id, limit, offset, { ownedFilter });
		return { rows, total: filteredTotal, ownedCount: owned, missingCount: total - owned };
	}),
});
