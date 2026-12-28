import { test, expect, describe, mock, beforeAll, afterAll } from "bun:test";
import { sign } from "@tma.js/init-data-node";
import { eq } from "drizzle-orm";
import { TestFixtures, caught } from "../../../../../packages/tests";
import { db } from "@girae/database/index";
import { users } from "@girae/database/schemas/users";
import { UsersDB } from "@girae/database/users";

const TOKEN = "test-token-not-a-real-secret";
mock.module("$env/dynamic/private", () => ({ env: { TELEGRAM_TOKEN: TOKEN } }));
const { router, createCaller } = await import("../router");

const procedures = Object.keys(router._def.procedures).filter((path) => path.startsWith("telegram."));
const REFUSED = { code: "FORBIDDEN", message: "banned" };

describe("a banned player in the mini app", () => {
	const fx = new TestFixtures();
	const telegramId = 910_000_000_000 + Math.floor(Math.random() * 1e9);
	const caller = createCaller({ tmaInitData: sign({ user: { id: telegramId, first_name: "Test" } } as any, TOKEN, new Date()) } as any);
	let userId: number;

	const call = (path: string) => path.split(".").reduce<any>((at, key) => at[key], caller)();
	const wallet = () => db.select({ coins: users.coins, usedDraws: users.usedDraws }).from(users).where(eq(users.id, userId)).then((rows) => rows[0]);

	beforeAll(async () => {
		userId = (await fx.user({ displayName: "Test Mini App Banned", platform: "telegram", platformId: String(telegramId) })).id;
		await UsersDB.addCoins(userId, 100_000);
		await UsersDB.setBanned(userId, true);
	});
	afterAll(() => fx.cleanup());

	test("there are procedures to check", () => expect(procedures.length).toBeGreaterThan(50));

	// no input on purpose: the refusal has to come before anything reads it
	test.each(procedures)("%s refuses", async (path) => {
		expect(await caught(call(path))).toMatchObject(REFUSED);
	});

	test("can't buy draws", async () => {
		const before = await wallet();
		expect(await caught(caller.telegram.store.buyGiroTier())).toMatchObject(REFUSED);
		expect(await wallet()).toEqual(before!);
	});

	test("gets back in once unbanned, and out again when banned", async () => {
		await UsersDB.setBanned(userId, false);
		expect(await caller.telegram.store.balance()).toBe((await wallet())!.coins);
		await UsersDB.setBanned(userId, true);
		expect(await caught(caller.telegram.store.balance())).toMatchObject(REFUSED);
	});

	test("a banned discord account with the same id doesn't lock out the telegram player", async () => {
		const id = telegramId + 1;
		await fx.user({ displayName: "Test Same Id Telegram", platform: "telegram", platformId: String(id) });
		const twin = await fx.user({ displayName: "Test Same Id Discord", platform: "discord", platformId: String(id) });
		await UsersDB.setBanned(twin.id, true);
		const other = createCaller({ tmaInitData: sign({ user: { id, first_name: "Test" } } as any, TOKEN, new Date()) } as any);
		expect(await other.telegram.store.balance()).toBe(0);
	});
});
