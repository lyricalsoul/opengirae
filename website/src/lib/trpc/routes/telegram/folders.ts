import { z } from 'zod';
import { TRPCError } from '@trpc/server';
import { generateWishlistImage } from '@girae/common/ditto';
import { CardsDB } from '@girae/database/cards';
import { DiscotecaDB } from '@girae/database/discoteca';
import { cleanFolderName, folderNameProblem, MAX_FOLDER_ITEMS, MAX_FOLDER_TEXT } from '@girae/database/folderRules';
import { FoldersDB, type Folder } from '@girae/database/folders';
import { telegramProcedure } from '$lib/trpc/middleware/telegramAuth';
import { t } from '$lib/trpc/t';
import type { WishItem } from '$lib/app/shelf.svelte';
import { hexColorInput } from './inventory';
import { idInput, me, resolveViewSubject } from './shelf';

const PICTURE_ITEMS = 10;

const name = z.string().max(200).transform(cleanFolderName);
const text = z.string().trim().max(MAX_FOLDER_TEXT);
const kind = z.enum(['cards', 'discoteca']);
const colors = z.object({ dark: hexColorInput, light: hexColorInput }).nullable();
const itemsInput = idInput.extend({ ids: z.array(z.number().int().positive()).min(1).max(MAX_FOLDER_ITEMS) });

async function itemsOf(folder: Folder, limit?: number): Promise<WishItem[]> {
	const ids = (await FoldersDB.getItemIds(folder.id)).slice(0, limit);
	const found: WishItem[] = folder.kind === 'cards'
		? (await CardsDB.getCardsByIds(ids)).map(({ id, name, imageUrl, rarityName, rarityEmoji }) => ({ id, name, imageUrl, rarityName, rarityEmoji }))
		: (await DiscotecaDB.getEntriesByIds(ids)).map(({ artworkUrl, ...entry }) => ({ ...entry, imageUrl: artworkUrl }));
	const byId = new Map(found.map((item) => [item.id, item]));
	return ids.flatMap((id) => byId.get(id) ?? []);
}

async function findFolder(id: number) {
	const folder = await FoldersDB.get(id);
	if (!folder) throw new TRPCError({ code: 'NOT_FOUND' });
	return folder;
}

export const telegramFoldersRouter = t.router({
	list: telegramProcedure
		.input(z.object({ targetUserId: z.number().int().positive().optional() }))
		.query(async ({ ctx, input }) => FoldersDB.list((await resolveViewSubject(ctx, input.targetUserId)).id)),

	get: telegramProcedure.input(idInput).query(async ({ ctx, input }) => {
		const folder = await findFolder(input.id);
		// refuses a private player's
		const [user] = await Promise.all([me(ctx), resolveViewSubject(ctx, folder.userId)]);
		const { id, name, kind, text, darkColor, lightColor } = folder;
		return { id, name, kind, text, colors: darkColor && lightColor ? { dark: darkColor, light: lightColor } : null, isMine: folder.userId === user.id, items: await itemsOf(folder) };
	}),

	create: telegramProcedure.input(z.object({ name, kind, text })).mutation(async ({ ctx, input }) => {
		const problem = folderNameProblem(input.name);
		if (problem) return { ok: false as const, reason: problem };
		const made = await FoldersDB.create((await me(ctx)).id, input);
		return made.ok ? { ok: true as const, id: made.folder.id } : { ok: false as const, reason: made.reason };
	}),

	update: telegramProcedure
		.input(idInput.extend({ name: name.optional(), kind: kind.optional(), text: text.optional(), colors: colors.optional() }))
		.mutation(async ({ ctx, input: { id, colors, ...changes } }) => {
			const problem = changes.name !== undefined && folderNameProblem(changes.name);
			if (problem) return { ok: false as const, reason: problem };
			return FoldersDB.update((await me(ctx)).id, id, { ...changes, ...(colors !== undefined ? { darkColor: colors?.dark ?? null, lightColor: colors?.light ?? null } : {}) });
		}),

	remove: telegramProcedure.input(idInput).mutation(async ({ ctx, input }) => FoldersDB.remove((await me(ctx)).id, input.id)),
	add: telegramProcedure.input(itemsInput).mutation(async ({ ctx, input }) => FoldersDB.addItems((await me(ctx)).id, input.id, input.ids)),
	take: telegramProcedure.input(itemsInput).mutation(async ({ ctx, input }) => FoldersDB.removeItems((await me(ctx)).id, input.id, input.ids)),
	reorder: telegramProcedure.input(itemsInput).mutation(async ({ ctx, input }) => FoldersDB.reorder((await me(ctx)).id, input.id, input.ids)),

	// the picture /pasta sends, with colors that weren't saved yet
	preview: telegramProcedure.input(idInput.extend({ colors })).query(async ({ ctx, input }) => {
		const folder = await findFolder(input.id);
		if (folder.userId !== (await me(ctx)).id) throw new TRPCError({ code: 'FORBIDDEN' });
		const items = await itemsOf(folder, PICTURE_ITEMS);
		const pictures = items.flatMap(({ id, name, imageUrl, type }) => (imageUrl ? { id, name, imageUrl, square: !!type } : []));
		return pictures.length ? generateWishlistImage(pictures, input.colors ? [input.colors.dark, input.colors.light] : undefined) : null;
	}),
});
