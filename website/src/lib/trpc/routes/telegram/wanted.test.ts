import { test, expect, describe, mock, beforeAll, afterAll } from "bun:test";
import { sign } from "@tma.js/init-data-node";
import { eq } from "drizzle-orm";
import { TestFixtures, seedWanted, seedWantedFunds } from "../../../../../../packages/tests";
import { db } from "@girae/database/index";
import { WANTED_REWARD } from "@girae/database/constants";
import { wantedClaims } from "@girae/database/schemas/wanted";

const TOKEN = "test-token-not-a-real-secret";
mock.module("$env/dynamic/private", () => ({ env: { TELEGRAM_TOKEN: TOKEN } }));
const { telegramWantedRouter } = await import("./wanted");

describe("the wanted card on the mini app", () => {
	const fx = new TestFixtures();
	const telegramId = 900_000_000_000 + Math.floor(Math.random() * 1e9);
	const caller = telegramWantedRouter.createCaller({
		tmaInitData: sign({ user: { id: telegramId, first_name: "Test" } } as any, TOKEN, new Date()),
	} as any);
	let userId: number, cardId: number;

	beforeAll(async () => {
		userId = (await fx.user({ displayName: "Test Mini App Wanted", platform: "telegram", platformId: String(telegramId) })).id;
		const { id: categoryId } = await fx.category({ name: `Wanted App ${Bun.randomUUIDv7()}` });
		const { id: subcategoryId } = await fx.subcategory({ categoryId, name: "Wanted App Sub" });
		cardId = (await fx.card({ name: "Wanted App Card", subcategoryId })).id;
		await seedWantedFunds(fx, WANTED_REWARD);
		fx.onCleanup(async () => { await db.delete(wantedClaims).where(eq(wantedClaims.userId, userId)); });
	});
	afterAll(() => fx.cleanup());

	test("shows the card and hands in the signed-in player's copy once", async () => {
		await seedWanted(fx, cardId);
		await fx.ownCard(userId, cardId, 1);
		const shown = await caller.get();
		expect(shown).toMatchObject({ reward: WANTED_REWARD, owned: 1, claimed: false, funded: true, card: { id: cardId } });
		expect(await caller.handIn({ wantedId: shown!.id })).toEqual({ ok: true, reward: WANTED_REWARD });
		expect(await caller.handIn({ wantedId: shown!.id })).toEqual({ ok: false, reason: "already" });
		expect(await caller.get()).toMatchObject({ owned: 0, claimed: true });
	});
});
