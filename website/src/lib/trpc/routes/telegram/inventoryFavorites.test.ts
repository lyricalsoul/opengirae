import { test, expect, describe, mock, beforeAll, beforeEach, afterAll } from "bun:test";
import { sign } from "@tma.js/init-data-node";
import { eq } from "drizzle-orm";
import { TestFixtures, designId } from "../../../../../../packages/tests";
import { db } from "@girae/database/index";
import { userDiscoteca } from "@girae/database/schemas/discoteca";
import { DiscotecaDB } from "@girae/database/discoteca";
import { UsersDB } from "@girae/database/users";

const TOKEN = "test-token-not-a-real-secret";
mock.module("$env/dynamic/private", () => ({ env: { TELEGRAM_TOKEN: TOKEN } }));
const { telegramInventoryRouter } = await import("./inventory");

describe("favorite album and song on the mini app", () => {
	const fx = new TestFixtures();
	const telegramId = 900_000_000_000 + Math.floor(Math.random() * 1e9);
	const requests: any[] = [];
	const previous = { url: process.env.DITTO_URL, key: process.env.DITTO_API_KEY };
	let generator: ReturnType<typeof Bun.serve>;
	let userId: number, album: number, song: number, notOwned: number;

	const caller = telegramInventoryRouter.createCaller({
		tmaInitData: sign({ user: { id: telegramId, first_name: "Test" } } as any, TOKEN, new Date()),
	} as any);

	beforeAll(async () => {
		generator = Bun.serve({
			port: 0,
			async fetch(req) {
				requests.push(await req.json());
				return Response.json({ url: "https://generator.example.com/results/a.jpg" });
			},
		});
		process.env.DITTO_URL = `http://localhost:${generator.port}`;
		process.env.DITTO_API_KEY = "test";
		userId = (await fx.user({ displayName: "Test Mini App Favorites", platform: "telegram", platformId: String(telegramId) })).id;
		album = (await fx.discotecaEntry({ name: "Test Fav Album", type: "album" })).id;
		song = (await fx.discotecaEntry({ name: "Test Fav Song", type: "single" })).id;
		notOwned = (await fx.discotecaEntry({ type: "album" })).id;
		fx.onCleanup(async () => {
			await UsersDB.updateUserProfile(userId, { favoriteDiscotecaAlbumId: null, favoriteDiscotecaSingleId: null });
			await db.delete(userDiscoteca).where(eq(userDiscoteca.userId, userId));
		});
		await DiscotecaDB.addUserDiscoteca(userId, album);
		await DiscotecaDB.addUserDiscoteca(userId, song);
	});

	beforeEach(async () => {
		requests.length = 0;
		await UsersDB.updateUserProfile(userId, { favoriteDiscotecaAlbumId: null, favoriteDiscotecaSingleId: null });
	});

	afterAll(async () => {
		process.env.DITTO_URL = previous.url;
		process.env.DITTO_API_KEY = previous.key;
		generator.stop(true);
		await fx.cleanup();
	});

	test("picks and removes them independently", async () => {
		await caller.saveProfile({ favoriteAlbumId: album, favoriteSongId: song });
		expect(await caller.myProfile()).toMatchObject({ favoriteAlbum: { id: album, name: "Test Fav Album" }, favoriteSong: { id: song } });

		await caller.saveProfile({ favoriteAlbumId: null });
		expect(await caller.myProfile()).toMatchObject({ favoriteAlbum: null, favoriteSong: { id: song } });

		await caller.saveProfile({ bio: "oi" });
		expect((await caller.myProfile()).favoriteSong?.id).toBe(song);
	});

	test("refuses what the user does not own, and the wrong type", async () => {
		await expect(caller.saveProfile({ favoriteAlbumId: notOwned })).rejects.toThrow("not_owned");
		await expect(caller.saveProfile({ favoriteAlbumId: song })).rejects.toThrow("not_owned");
		await expect(caller.render({ favoriteAlbumId: notOwned })).rejects.toThrow("not_owned");
		expect((await caller.myProfile()).favoriteAlbum).toBeNull();
	});

	test("a favorite that was traded away does not block other edits", async () => {
		await UsersDB.updateUserProfile(userId, { favoriteDiscotecaAlbumId: notOwned });
		await caller.saveProfile({ bio: "nova", favoriteAlbumId: notOwned });
		expect((await caller.myProfile()).bio).toBe("nova");
	});

	test("the preview shows unsaved picks as a still picture, and no music unless asked", async () => {
		await caller.render({ favoriteAlbumId: album, favoriteSongId: song });
		expect(requests.at(-1).data.music).toMatchObject({ title: "Test Fav Song", video: false });
		await caller.render({ favoriteAlbumId: null, favoriteSongId: null });
		expect(requests.at(-1).data.music).toBeUndefined();
		await caller.render({});
		expect(requests.at(-1).data.music).toBeUndefined();
	});

	test("lists owned entries of one type", async () => {
		expect((await caller.myDiscoteca({ type: "album" })).rows.map((r) => r.id)).toEqual([album]);
	});

	test("takes the sticker off, in the preview too, and leaves it alone unless asked", async () => {
		const sticker = (await fx.storeItem({ title: `Test Sticker ${Date.now()}`, type: "sticker", price: 0 })).id;
		await UsersDB.updateUserProfile(userId, { equipedStickerId: sticker });
		const equipped = async () => UsersDB.getEquippedItemIds((await UsersDB.getUserProfileByPlatformAccount("telegram", String(telegramId)))!.user_profiles).sticker;

		await caller.render({});
		expect(requests.at(-1).data.stickerURL).toBeTruthy();
		await caller.render({ stickerId: null });
		expect(requests.at(-1).data.stickerURL).toBeUndefined();

		await caller.save({});
		expect(await equipped()).toBe(sticker);
		await caller.save({ stickerId: null });
		expect(await equipped()).toBeNull();
	});

	test("the album cover can take the sticker's place", async () => {
		expect((await caller.myProfile()).replaceStickerWithCover).toBe(false);
		await caller.render({ favoriteAlbumId: album, favoriteSongId: null, replaceStickerWithCover: true });
		expect(requests.at(-1).data.music).toMatchObject({ replaceStickerWithCover: true });

		await caller.saveProfile({ favoriteAlbumId: album, replaceStickerWithCover: true });
		expect((await caller.myProfile()).replaceStickerWithCover).toBe(true);
		await caller.saveProfile({ bio: "oi" });
		expect((await caller.myProfile()).replaceStickerWithCover).toBe(true);
		await caller.saveProfile({ replaceStickerWithCover: false });
		expect((await caller.myProfile()).replaceStickerWithCover).toBe(false);
	});

	test("the background color of a design that has one", async () => {
		await UsersDB.updateUserProfile(userId, { equipedProfileId: await designId("flip3d_profile") });
		expect((await caller.myProfile()).backgroundColor).toBeNull();
		await caller.render({ backgroundColor: "#ffb9dc" });
		expect(requests.at(-1)).toMatchObject({ theme: "flip3d_profile", still: true, data: { backgroundColor: "#ffb9dc" } });
		expect((await caller.myProfile()).backgroundColor).toBeNull();

		await caller.saveProfile({ backgroundColor: "#ffb9dc" });
		await caller.saveProfile({ bio: "oi" });
		expect((await caller.myProfile()).backgroundColor).toBe("#ffb9dc");
		await caller.render({ backgroundColor: null });
		expect(requests.at(-1).data.backgroundColor).toBeUndefined();
		await caller.render({ designId: null });
		expect(requests.at(-1).theme).toBe("default_profile");
		await caller.saveProfile({ backgroundColor: null });
		expect((await caller.myProfile()).backgroundColor).toBeNull();
		await expect(caller.saveProfile({ backgroundColor: "red" })).rejects.toThrow();
	});

	test("refuses to equip an item the user doesn't own", async () => {
		const itemId = (await fx.storeItem({ title: `Test Not Owned ${Date.now()}`, type: "background", price: 0 })).id;
		await expect(caller.save({ backgroundId: itemId })).rejects.toThrow("not_owned");
	});
});
