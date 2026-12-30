import { z } from 'zod';
import { TRPCError } from '@trpc/server';
import { playerProcedure } from '#lib/trpc/middleware/playerAuth.ts';
import { UsersDB } from '@girae/database/users';
import type { Player } from '#lib/server/player/resolve.ts';

export const idInput = z.object({ id: z.number().int().positive() });

export const listInput = z.object({
	query: z.string().max(100).optional(),
	limit: z.number().int().positive().max(100).optional(),
	offset: z.number().int().nonnegative().optional(),
});

export const viewingInput = listInput.extend({ targetUserId: z.number().int().positive().optional() });

export const groupInput = idInput.extend(viewingInput.omit({ query: true }).shape).extend({ ownedFilter: z.enum(['owned', 'missing']).optional() });

export async function resolveViewSubject(ctx: { player: Player }, targetUserId: number | undefined) {
	const { user } = ctx.player;
	if (!targetUserId || targetUserId === user.id) return user;

	const target = await UsersDB.getUserById(targetUserId);
	if (!target) throw new TRPCError({ code: 'NOT_FOUND' });
	if (!UsersDB.isViewable(user.id, target)) throw new TRPCError({ code: 'FORBIDDEN' });
	return target;
}

// what a player can do with cards, and with albums and singles. `ids` are card ids in one router and entry ids in the other
export function shelfProcedures(shelf: {
	sell: (userId: number, ids: number[]) => Promise<{ ok: false } | { ok: true; results: { remainingCount: number; coinsAwarded: number }[] }>;
	owns: (userId: number, id: number) => Promise<unknown>;
	isFavorite: (user: Player['user'], id: number) => boolean | Promise<boolean>;
	isTradable: (userId: number, id: number) => Promise<boolean>;
	setTradable: (userId: number, id: number, tradable: boolean) => Promise<unknown>;
	isOnWishlist: (userId: number, id: number) => Promise<boolean>;
	addToWishlist: (userId: number, id: number) => Promise<unknown>;
	removeFromWishlist: (userId: number, id: number) => Promise<unknown>;
	reorderWishlist: (userId: number, ids: number[]) => Promise<unknown>;
	isOnGoals: (userId: number, id: number) => Promise<boolean>;
	addToGoals: (userId: number, id: number) => Promise<unknown>;
	removeFromGoals: (userId: number, id: number) => Promise<unknown>;
}) {
	const change = (run: (userId: number, id: number) => Promise<unknown>) =>
		playerProcedure.input(idInput).mutation(async ({ ctx, input }) => {
			await run(ctx.player.user.id, input.id);
			return { ok: true };
		});

	return {
		discard: playerProcedure
			.input(idInput.extend({ quantity: z.number().int().positive().max(999) }))
			.mutation(async ({ ctx, input }) => {
				const { user } = ctx.player;
				const result = await shelf.sell(user.id, Array(input.quantity).fill(input.id));
				if (!result.ok) return null;
				const { remainingCount, coinsAwarded } = result.results[0]!;
				return { remainingCount, coinsAwarded };
			}),

		discardMany: playerProcedure
			.input(z.object({ ids: z.array(z.number().int().positive()).min(1).max(500) }))
			.mutation(async ({ ctx, input }) => {
				const { user } = ctx.player;
				return { ok: (await shelf.sell(user.id, input.ids)).ok };
			}),

		status: playerProcedure.input(idInput).query(async ({ ctx, input }) => {
			const { user } = ctx.player;
			const [onWishlist, tradable, isFavorite] = await Promise.all([
				shelf.isOnWishlist(user.id, input.id),
				shelf.isTradable(user.id, input.id),
				shelf.isFavorite(user, input.id),
			]);
			return { onWishlist, tradable, isFavorite };
		}),

		setTradable: playerProcedure.input(idInput.extend({ tradable: z.boolean() })).mutation(async ({ ctx, input }) => {
			const { user } = ctx.player;
			if (!(await shelf.owns(user.id, input.id))) throw new TRPCError({ code: 'BAD_REQUEST', message: 'not_owned' });
			await shelf.setTradable(user.id, input.id, input.tradable);
			return { ok: true };
		}),

		wishlistAdd: change(shelf.addToWishlist),
		wishlistRemove: change(shelf.removeFromWishlist),
		wishlistReorder: playerProcedure
			.input(z.object({ ids: z.array(z.number().int().positive()).min(1).max(200) }))
			.mutation(async ({ ctx, input }) => {
				await shelf.reorderWishlist(ctx.player.user.id, input.ids);
				return { ok: true };
			}),

		goalStatus: playerProcedure.input(idInput).query(async ({ ctx, input }) => shelf.isOnGoals(ctx.player.user.id, input.id)),
		goalAdd: change(shelf.addToGoals),
		goalRemove: change(shelf.removeFromGoals),
	};
}
