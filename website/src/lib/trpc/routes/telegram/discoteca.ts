import { z } from 'zod';
import { playerProcedure } from '#lib/trpc/middleware/playerAuth.ts';
import { t } from '#lib/trpc/t.ts';
import { DiscotecaDB } from '@girae/database/discoteca';
import { SettingsDB } from '@girae/database/settings';
import { groupInput, idInput, listInput, resolveViewSubject, shelfProcedures, viewingInput } from './shelf';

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

	enabled: playerProcedure.query(() => SettingsDB.isDiscotecaEnabled()),

	owned: playerProcedure.input(viewingInput.extend({ type: z.enum(['album', 'single']) })).query(async ({ ctx, input }) => {
		const { targetUserId, type, query, limit = PAGE_SIZE, offset = 0 } = input;
		const subject = await resolveViewSubject(ctx, targetUserId);
		const { rows, filteredTotal } = await DiscotecaDB.getEntriesByType(type, subject.id, limit, offset, { ownedFilter: 'owned', query });
		return { rows, total: filteredTotal };
	}),

	wishlist: playerProcedure.input(viewingInput.omit({ query: true }).extend({ owned: z.boolean().optional() })).query(async ({ ctx, input }) => {
		const { targetUserId, ...opts } = input;
		const subject = await resolveViewSubject(ctx, targetUserId);
		return DiscotecaDB.getWishlist(subject.id, opts);
	}),

	search: playerProcedure.input(listInput).query(async ({ ctx, input }) => {
		const { query = '', limit = PAGE_SIZE, offset = 0 } = input;
		const { rows, filteredTotal } = await DiscotecaDB.searchEntriesPage(ctx.player.user.id, query, limit, offset);
		return { rows, total: filteredTotal };
	}),

	genres: playerProcedure.input(listInput).query(async ({ ctx, input }) => DiscotecaDB.getGenreProgress(ctx.player.user.id, input)),
	artists: playerProcedure.input(listInput).query(async ({ ctx, input }) => DiscotecaDB.getArtistProgress(ctx.player.user.id, input)),

	groupItems: playerProcedure.input(groupInput.extend({ by: z.enum(['genre', 'artist']) })).query(async ({ ctx, input }) => {
		const { by, id, targetUserId, ownedFilter, limit = PAGE_SIZE, offset = 0 } = input;
		const subject = await resolveViewSubject(ctx, targetUserId);
		const page = by === 'genre' ? DiscotecaDB.getEntriesForGenre : DiscotecaDB.getArtistEntriesPage;
		const { rows, total, owned, filteredTotal } = await page(id, subject.id, limit, offset, { ownedFilter });
		return { rows, total: filteredTotal, ownedCount: owned, missingCount: total - owned };
	}),
});
