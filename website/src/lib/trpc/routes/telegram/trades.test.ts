import { test, expect, describe, mock, beforeAll, afterAll } from "bun:test";
import { sign } from "@tma.js/init-data-node";
import { eq, inArray, or } from "drizzle-orm";
import { TestFixtures } from "../../../../../../packages/tests";
import { db } from "@girae/database/index";
import { trades, userCards, wishlist } from "@girae/database/schemas/cards";
import { users } from "@girae/database/schemas/users";
import { SettingsDB } from "@girae/database/settings";

const TOKEN = "test-token-not-a-real-secret";
mock.module("#lib/server/env.ts", () => ({ env: { TELEGRAM_TOKEN: TOKEN } }));
const { telegramTradesRouter } = await import("./trades");

const c = (cardId: number, count = 1) => ({ cardId, entryId: null, count });

describe("the trade market on the mini app", () => {
	const fx = new TestFixtures();
	const player = async (name: string) => {
		const telegramId = 900_000_000_000 + Math.floor(Math.random() * 1e9);
		const { id } = await fx.user({ displayName: name, platform: "telegram", platformId: String(telegramId) });
		const caller = telegramTradesRouter.createCaller({ tmaInitData: sign({ user: { id: telegramId, first_name: "Test" } } as any, TOKEN, new Date()) } as any);
		return { id, caller };
	};
	type Player = Awaited<ReturnType<typeof player>>;
	let ana: Player, bia: Player, caio: Player, anas: number, bias: number, enabled: boolean;

	beforeAll(async () => {
		enabled = await SettingsDB.isTradeMarketEnabled();
		await SettingsDB.setTradeMarketEnabled(true);
		[ana, bia, caio] = [await player("Test App Ana"), await player("Test App Bia"), await player("Test App Caio")];
		anas = (await fx.card({ name: "Test App Card Ana" })).id;
		bias = (await fx.card({ name: "Test App Card Bia" })).id;
		await db.insert(userCards).values([{ userId: ana.id, cardId: anas, count: 3, tradable: true }, { userId: bia.id, cardId: bias, count: 3, tradable: true }]);
		await db.insert(wishlist).values([{ userId: ana.id, cardId: bias, position: 0 }, { userId: bia.id, cardId: anas, position: 0 }]);
		fx.onCleanup(async () => {
			const ids = [ana.id, bia.id, caio.id];
			await db.delete(trades).where(or(inArray(trades.user1Id, ids), inArray(trades.user2Id, ids)));
			await db.delete(userCards).where(inArray(userCards.userId, ids));
			await db.delete(wishlist).where(inArray(wishlist.userId, ids));
		});
	});
	afterAll(async () => {
		await SettingsDB.setTradeMarketEnabled(enabled);
		await fx.cleanup();
	});

	test("publishing finds matches, and a trade needs both players", async () => {
		// only someone who also has a listing gets a match
		expect(await bia.caller.publish({ givesTroco: true, wantsWishlist: true, give: [], options: [] })).toMatchObject({ ok: true, matches: 0 });
		const published = await ana.caller.publish({ givesTroco: true, wantsWishlist: true, give: [], options: [] });
		expect(published).toMatchObject({ ok: true, matches: 1 });
		const market = await bia.caller.market({});
		expect(market).toEqual([expect.objectContaining({ name: "Test App Ana", even: true })]);
		expect(await bia.caller.home()).toEqual({ waiting: 1, listings: 1 });
		expect((await bia.caller.items({ list: 'theirs', partnerId: ana.id })).rows).toMatchObject([{ cardId: anas, wished: true }]);
		expect((await bia.caller.items({ list: 'mine', partnerId: ana.id })).rows).toMatchObject([{ cardId: bias, wished: true }]);
		expect((await bia.caller.items({ list: 'mine', partnerId: ana.id })).rows).toMatchObject([{ owned: 3 }]);
		const [match] = (await bia.caller.offers({ box: 'received' })).rows;
		expect(await bia.caller.answer({ offerId: match!.id, accept: true })).toEqual({ ok: true, sent: true });
		const [offer] = (await ana.caller.offers({ box: 'received' })).rows;
		expect(await ana.caller.answer({ offerId: offer!.id, accept: true })).toEqual({ ok: true, sent: false });
		// the listing outlives the trade
		expect(await bia.caller.market({})).toMatchObject([{ name: "Test App Ana" }]);
	});

	test("an offer is answered only by who received it", async () => {
		const sent = await bia.caller.send({ toUserId: ana.id, given: [c(bias)], picked: [c(anas)] });
		if (!sent.ok) throw new Error(sent.reason);
		expect(await caio.caller.trade({ offerId: sent.offerId })).toBeNull();
		expect(await caio.caller.answer({ offerId: sent.offerId, accept: true })).toEqual({ ok: false, reason: 'gone' });
		expect(await caio.caller.cancel({ offerId: sent.offerId })).toBe(false);
		expect((await ana.caller.offers({ box: 'received' })).rows[0]).toMatchObject({ id: sent.offerId, from: [{ cardId: bias }] });
		expect(await ana.caller.answer({ offerId: sent.offerId, accept: false })).toEqual({ ok: true, sent: false });
	});

	test("a card that isn't marked can be offered, and offering it marks it", async () => {
		const mine = (await fx.card({ name: "Test App Card Caio" })).id;
		await db.insert(userCards).values({ userId: caio.id, cardId: mine, count: 1, tradable: false });
		expect((await caio.caller.items({ list: 'mine' })).rows).toEqual([]);
		expect((await caio.caller.items({ list: 'owned', partnerId: ana.id })).rows).toMatchObject([{ cardId: mine, owned: 1, rarityName: expect.any(String) }]);
		expect(await caio.caller.send({ toUserId: ana.id, given: [c(mine)], picked: [c(anas)] })).toMatchObject({ ok: true });
		expect((await caio.caller.items({ list: 'mine' })).rows).toMatchObject([{ cardId: mine }]);
	});

	test("a private player's list can't be opened by id", async () => {
		await db.update(users).set({ privacyMode: true }).where(eq(users.id, ana.id));
		await expect(caio.caller.items({ list: 'theirs', partnerId: ana.id })).rejects.toThrow('FORBIDDEN');
		await expect(caio.caller.items({ list: 'mine', partnerId: ana.id })).rejects.toThrow('FORBIDDEN');
		await expect(caio.caller.categories({ list: 'theirs', partnerId: ana.id })).rejects.toThrow('FORBIDDEN');
		await db.update(users).set({ privacyMode: false }).where(eq(users.id, ana.id));
	});

	test("an item has to be a card or an album, never both", async () => {
		await expect(caio.caller.whoHas({ item: { cardId: anas, entryId: anas } })).rejects.toThrow();
		await expect(caio.caller.whoHas({ item: { cardId: null, entryId: null } })).rejects.toThrow();
		expect((await caio.caller.whoHas({ item: { cardId: anas, entryId: null } })).rows.map(r => r.userId)).toContain(ana.id);
	});

	test("everything is closed while the setting is off", async () => {
		expect(await ana.caller.enabled()).toBe(true);
		await SettingsDB.setTradeMarketEnabled(false);
		try {
			expect(await ana.caller.enabled()).toBe(false);
			await expect(ana.caller.home()).rejects.toThrow('FORBIDDEN');
			await expect(ana.caller.publish({ givesTroco: true, wantsWishlist: true, give: [], options: [] })).rejects.toThrow('FORBIDDEN');
		} finally {
			await SettingsDB.setTradeMarketEnabled(true);
		}
	});
});
