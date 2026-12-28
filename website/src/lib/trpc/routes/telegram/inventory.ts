import { z } from 'zod';
import { TRPCError } from '@trpc/server';
import { playerProcedure } from '$lib/trpc/middleware/playerAuth';
import { t } from '$lib/trpc/t';
import { VanitiesDB } from '@girae/database/vanities';
import type { Player } from '$lib/server/player/resolve';
import { UsersDB } from '@girae/database/users';
import { DiscotecaDB } from '@girae/database/discoteca';
import { MAX_BIO_LENGTH } from '@girae/database/constants';
import { renderProfile } from '@girae/common/ditto';
import { warn } from '@girae/common/logger';

const typeInput = z.enum(['background', 'sticker', 'profile']);
export const hexColorInput = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Cor inválida');

// null is none, undefined leaves it as it is
const idInput = z.number().int().positive().nullable().optional();

// undefined keeps what is saved, null removes it
async function resolveFavorites({ platform, platformId }: Player, input: { favoriteAlbumId?: number | null; favoriteSongId?: number | null; replaceStickerWithCover?: boolean }) {
	const row = await UsersDB.getUserProfileByPlatformAccount(platform, platformId);
	const profile = row?.user_profiles;
	if (!row?.users || !profile) throw new TRPCError({ code: 'NOT_FOUND' });
	const userId = row.users.id;

	async function resolve(id: number | null | undefined, saved: number | null, type: 'album' | 'single') {
		// the saved one may have been traded away since, and that shouldn't block other edits
		if (id === undefined || id === saved) return saved;
		if (id === null) return null;
		const [entry, owned] = await Promise.all([DiscotecaDB.getEntryWithDetails(id), DiscotecaDB.getUserDiscoteca(userId, id)]);
		if (entry?.type !== type || !owned || owned.count <= 0) throw new TRPCError({ code: 'BAD_REQUEST', message: 'not_owned' });
		return id;
	}

	const [favoriteDiscotecaAlbumId, favoriteDiscotecaSingleId] = await Promise.all([
		resolve(input.favoriteAlbumId, profile.favoriteDiscotecaAlbumId, 'album'),
		resolve(input.favoriteSongId, profile.favoriteDiscotecaSingleId, 'single'),
	]);
	return { saved: profile, favorites: { userId: profile.userId, favoriteDiscotecaAlbumId, favoriteDiscotecaSingleId, replaceStickerWithCover: input.replaceStickerWithCover ?? profile.replaceStickerWithCover } };
}

async function favoriteEntry(id: number | null | undefined) {
	const entry = id ? await DiscotecaDB.getEntryWithDetails(id) : undefined;
	return entry ? { id: entry.id, name: entry.name, artistName: entry.artistName, artworkUrl: entry.artworkUrl } : null;
}

export const telegramInventoryRouter = t.router({
	myItems: playerProcedure
		.input(z.object({ type: typeInput, limit: z.number().int().positive().max(100).optional(), offset: z.number().int().nonnegative().optional() }))
		.query(async ({ ctx, input }) => {
			const { user } = ctx.player;
			const profileRow = await UsersDB.getUserProfileByPlatformAccount(ctx.player.platform, ctx.player.platformId);
			const equipped = UsersDB.getEquippedItemIds(profileRow?.user_profiles);
			return VanitiesDB.listOwnedStoreItems(user.id, input.type, { ...input, equippedId: equipped[input.type] });
		}),

	myDiscoteca: playerProcedure
		.input(z.object({
			type: z.enum(['album', 'single']),
			query: z.string().max(100).optional(),
			limit: z.number().int().positive().max(100).optional(),
			offset: z.number().int().nonnegative().optional(),
		}))
		.query(async ({ ctx, input }) => {
			const { user } = ctx.player;
			const { type, ...opts } = input;
			return DiscotecaDB.listOwnedEntries(user.id, type, opts);
		}),

	myProfile: playerProcedure.query(async ({ ctx }) => {
		const profileRow = await UsersDB.getUserProfileByPlatformAccount(ctx.player.platform, ctx.player.platformId);
		const [favoriteAlbum, favoriteSong] = await Promise.all([
			favoriteEntry(profileRow?.user_profiles?.favoriteDiscotecaAlbumId),
			favoriteEntry(profileRow?.user_profiles?.favoriteDiscotecaSingleId),
		]);
		return {
			favoriteAlbum,
			favoriteSong,
			bio: profileRow?.user_profiles?.bio ?? '',
			favoriteColor: profileRow?.user_profiles?.favoriteColor ?? '#000000',
			favoriteCardColor: profileRow?.user_profiles?.favoriteCardColor ?? null,
			hideEmojis: profileRow?.user_profiles?.hideProfileEmojis ?? false,
			backgroundColor: profileRow?.user_profiles?.profileBackgroundColor ?? null,
			replaceStickerWithCover: profileRow?.user_profiles?.replaceStickerWithCover ?? false,
		};
	}),

	render: playerProcedure
		.input(z.object({
			backgroundId: z.number().int().positive().optional(),
			stickerId: idInput,
			bio: z.string().max(MAX_BIO_LENGTH).optional(),
			favoriteColor: hexColorInput.optional(),
			favoriteCardColor: hexColorInput.nullable().optional(),
			backgroundColor: hexColorInput.nullable().optional(),
			// null is the standard design
			designId: idInput,
			hideEmojis: z.boolean().optional(),
			favoriteAlbumId: idInput,
			favoriteSongId: idInput,
			replaceStickerWithCover: z.boolean().optional(),
		}))
		.query(async ({ ctx, input }) => {
			const { favoriteAlbumId, favoriteSongId, replaceStickerWithCover, ...overrides } = input;
			// music is opt-in: the album cover can hide the sticker being previewed
			const withMusic = favoriteAlbumId !== undefined || favoriteSongId !== undefined;
			const favorites = withMusic ? (await resolveFavorites(ctx.player, input)).favorites : undefined;
			return renderProfile(ctx.player.platform, ctx.player.platformId, { ...overrides, favorites });
		}),

	save: playerProcedure
		.input(z.object({ backgroundId: z.number().int().positive().optional(), stickerId: idInput, designId: idInput }))
		.mutation(async ({ ctx, input }) => {
			const { user } = ctx.player;
			for (const [type, id] of [['background', input.backgroundId], ['sticker', input.stickerId], ['profile', input.designId]] as const) {
				const result = id && await VanitiesDB.equipItem(user.id, type, id);
				if (result && !result.ok) throw new TRPCError({ code: 'BAD_REQUEST', message: result.reason });
			}
			// null takes it off, undefined leaves it
			if (input.stickerId === null) await UsersDB.updateUserProfile(user.id, { equipedStickerId: null });
			if (input.designId === null) await VanitiesDB.unequipDesign(user.id);
			return { ok: true };
		}),

	saveProfile: playerProcedure
		.input(z.object({
			bio: z.string().max(MAX_BIO_LENGTH).optional(),
			favoriteColor: hexColorInput.optional(),
			favoriteCardColor: hexColorInput.nullable().optional(),
			backgroundColor: hexColorInput.nullable().optional(),
			hideEmojis: z.boolean().optional(),
			favoriteAlbumId: idInput,
			favoriteSongId: idInput,
			replaceStickerWithCover: z.boolean().optional(),
		}))
		.mutation(async ({ ctx, input }) => {
			const { user, platform, platformId } = ctx.player;
			const { hideEmojis, backgroundColor, favoriteAlbumId, favoriteSongId, ...rest } = input;
			const { saved, favorites } = await resolveFavorites(ctx.player, { favoriteAlbumId, favoriteSongId, replaceStickerWithCover: rest.replaceStickerWithCover });
			await UsersDB.updateUserProfile(user.id, {
				...rest,
				...(hideEmojis !== undefined ? { hideProfileEmojis: hideEmojis } : {}),
				...(backgroundColor !== undefined ? { profileBackgroundColor: backgroundColor } : {}),
				...(favoriteAlbumId !== undefined ? { favoriteDiscotecaAlbumId: favorites.favoriteDiscotecaAlbumId } : {}),
				...(favoriteSongId !== undefined ? { favoriteDiscotecaSingleId: favorites.favoriteDiscotecaSingleId } : {}),
			});

			const picked = (favorites.favoriteDiscotecaAlbumId && favorites.favoriteDiscotecaAlbumId !== saved.favoriteDiscotecaAlbumId)
				|| (favorites.favoriteDiscotecaSingleId && favorites.favoriteDiscotecaSingleId !== saved.favoriteDiscotecaSingleId)
				|| (favorites.replaceStickerWithCover && !saved.replaceStickerWithCover && favorites.favoriteDiscotecaAlbumId);
			// a new moving cover takes the generator seconds, so get it ready before the next /profile
			if (picked && !saved.equipedProfileId) void renderProfile(platform, platformId, { favorites, video: true }).catch((e) => warn('profile', `could not prepare the cover: ${e}`));
			return { ok: true };
		}),
});
