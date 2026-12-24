import { test, expect, describe, mock, beforeAll, afterAll } from "bun:test";
import { sign } from "@tma.js/init-data-node";
import { eq } from "drizzle-orm";
import { TestFixtures } from "../../../../../../packages/tests";
import { db } from "@girae/database/index";
import { users } from "@girae/database/schemas/users";
import { discotecaWishlist, userDiscoteca } from "@girae/database/schemas/discoteca";
import { DiscotecaDB } from "@girae/database/discoteca";

const TOKEN = "test-token-not-a-real-secret";
mock.module("$env/dynamic/private", () => ({ env: { TELEGRAM_TOKEN: TOKEN } }));
const { telegramDiscotecaRouter } = await import("./discoteca");

describe("the discoteca on the mini app", () => {
	const fx = new TestFixtures();
	const telegramId = 900_000_000_000 + Math.floor(Math.random() * 1e9);
	const caller = telegramDiscotecaRouter.createCaller({
		tmaInitData: sign({ user: { id: telegramId, first_name: "Test" } } as any, TOKEN, new Date()),
	} as any);
	let userId: number, otherId: number, artistId: number, album: number, single: number;

	beforeAll(async () => {
		userId = (await fx.user({ displayName: "Test Mini App Disco", platform: "telegram", platformId: String(telegramId) })).id;
		otherId = (await fx.user({ displayName: "Test Mini App Disco Other" })).id;
		artistId = (await fx.discotecaArtist({ name: `Test Mini App ${Bun.randomUUIDv7()}` })).id;
		album = (await fx.discotecaEntry({ name: "Test App Album", artistId, type: "album" })).id;
		single = (await fx.discotecaEntry({ name: "Test App Single", artistId, type: "single" })).id;
		fx.onCleanup(async () => {
			for (const id of [userId, otherId]) {
				await db.delete(discotecaWishlist).where(eq(discotecaWishlist.userId, id));
				await db.delete(userDiscoteca).where(eq(userDiscoteca.userId, id));
			}
		});
		await db.transaction((client) => DiscotecaDB.grantWithClient(client, userId, [{ entryId: album, count: 3 }]));
		await DiscotecaDB.addUserDiscoteca(otherId, single);
	});
	afterAll(() => fx.cleanup());

	test("lists what the signed-in player owns, or another player's when it isn't private", async () => {
		expect((await caller.owned({ type: "album" })).rows.map((r) => r.id)).toEqual([album]);
		expect((await caller.owned({ type: "single" })).rows).toEqual([]);
		expect((await caller.owned({ type: "single", targetUserId: otherId })).rows.map((r) => r.id)).toEqual([single]);

		await db.update(users).set({ privacyMode: true }).where(eq(users.id, otherId));
		await expect(caller.owned({ type: "single", targetUserId: otherId })).rejects.toThrow("FORBIDDEN");
		await expect(caller.groupItems({ by: "artist", id: artistId, targetUserId: otherId })).rejects.toThrow("FORBIDDEN");
		await expect(caller.wishlist({ targetUserId: otherId })).rejects.toThrow("FORBIDDEN");
	});

	test("an artist shows what is owned and what is missing", async () => {
		const missing = await caller.groupItems({ by: "artist", id: artistId, ownedFilter: "missing" });
		expect(missing).toMatchObject({ total: 1, ownedCount: 1, missingCount: 1 });
		expect(missing.rows.map((r) => r.id)).toEqual([single]);
	});

	test("wishes and the tradable mark", async () => {
		await caller.wishlistAdd({ id: single });
		expect(await caller.status({ id: single })).toMatchObject({ onWishlist: true, tradable: false, isFavorite: false });
		await caller.setTradable({ id: album, tradable: true });
		expect((await caller.status({ id: album })).tradable).toBe(true);
		await expect(caller.setTradable({ id: single, tradable: true })).rejects.toThrow("not_owned");
	});

	test("sells only the player's own copies", async () => {
		expect(await caller.discard({ id: single, quantity: 1 })).toBeNull();
		expect(await caller.discard({ id: album, quantity: 2 })).toMatchObject({ remainingCount: 1 });
		expect(await caller.discardMany({ ids: [album, album] })).toEqual({ ok: false });
		expect((await DiscotecaDB.getUserDiscoteca(userId, album))!.count).toBe(1);
	});
});
