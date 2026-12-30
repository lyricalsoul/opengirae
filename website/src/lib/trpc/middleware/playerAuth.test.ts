import { test, expect, describe, mock, beforeAll, afterAll } from "bun:test";
import { sign } from "@tma.js/init-data-node";
import { createHash } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { TestFixtures, caught } from "../../../../../packages/tests";
import { db } from "@girae/database/index";
import { playerSessions } from "@girae/database/schemas/users";
import { PlayerSessionsDB } from "@girae/database/playerSessions";
import { UsersDB } from "@girae/database/users";

const TOKEN = "test-token-not-a-real-secret";
mock.module("$env/dynamic/private", () => ({ env: { TELEGRAM_TOKEN: TOKEN } }));
const { router, createCaller } = await import("../router");

const INVALID_INIT_DATA = "user=%7B%22id%22%3A123%7D&auth_date=1700000000&hash=0000000000000000000000000000000000000000000000000000000000000000";
const procedures = Object.keys(router._def.procedures).filter((path) => path.startsWith("telegram."));
const initData = (id: number, when = new Date(), token = TOKEN) => sign({ user: { id, first_name: "Test" } } as any, token, when);

describe("playerProcedure", () => {
	const fx = new TestFixtures();
	const telegramId = 920_000_000_000 + Math.floor(Math.random() * 1e9);
	// past 2^53, so anything that makes it a number breaks the test
	const discordId = String(9_200_000_000_000_000_001n + BigInt(Math.floor(Math.random() * 1e12)));
	let tg: { id: number }, dc: { id: number };
	let tgSession: string, dcSession: string;

	const as = (credentials: object) => createCaller(credentials as any);
	const refusal = async (credentials: object) => {
		const e = (await caught(as(credentials).telegram.store.balance())) as { code: string; message: string };
		return `${e.code} ${e.message}`;
	};

	beforeAll(async () => {
		tg = await fx.user({ displayName: "Test Player Tg", platform: "telegram", platformId: String(telegramId) });
		dc = await fx.user({ displayName: "Test Player Dc", platform: "discord", platformId: discordId });
		await UsersDB.addCoins(dc.id, 100_000);
		tgSession = (await PlayerSessionsDB.create("telegram", String(telegramId)))!;
		dcSession = (await PlayerSessionsDB.create("discord", discordId))!;
	});
	afterAll(() => fx.cleanup());

	test.each(procedures)("%s refuses someone signed out", async (path) => {
		const call = path.split(".").reduce<any>((at, key) => at[key], as({}));
		expect(await caught(call())).toMatchObject({ code: "UNAUTHORIZED", message: "signed_out" });
	});

	test("rejects an invalid/tampered initData signature", async () => {
		expect(await refusal({ tmaInitData: INVALID_INIT_DATA })).toBe("UNAUTHORIZED invalid");
	});

	test("init data signed for another bot is invalid, however old", async () => {
		expect(await refusal({ tmaInitData: initData(telegramId, new Date(1e12), "another-token") })).toBe("UNAUTHORIZED invalid");
	});

	test("real init data over 24 hours old is stale", async () => {
		expect(await refusal({ tmaInitData: initData(telegramId, new Date(Date.now() - 25 * 3600_000)) })).toBe("UNAUTHORIZED stale");
	});

	test("someone who never played is told so", async () => {
		expect(await refusal({ tmaInitData: initData(telegramId + 7) })).toBe("NOT_FOUND never_played");
	});

	test("init data that is wrong never falls back to a session", async () => {
		expect(await refusal({ tmaInitData: INVALID_INIT_DATA, sessionToken: dcSession })).toBe("UNAUTHORIZED invalid");
	});

	test("init data and a session both reach the same telegram player", async () => {
		for (const credentials of [{ tmaInitData: initData(telegramId) }, { sessionToken: tgSession }]) {
			expect(await as(credentials).telegram.cards.myDisplayName()).toBe("Test Player Tg");
		}
	});

	test("a discord player reads, buys and edits their own account", async () => {
		const caller = as({ sessionToken: dcSession });
		expect(await caller.telegram.cards.myDisplayName()).toBe("Test Player Dc");
		const before = await caller.telegram.store.balance();
		const bought = await caller.telegram.store.buyGiroTier();
		if (!bought.ok) throw new Error(bought.reason);
		expect(await caller.telegram.store.balance()).toBe(before - bought.price);

		await caller.telegram.inventory.saveProfile({ bio: "vim do discord" });
		expect((await caller.telegram.inventory.myProfile()).bio).toBe("vim do discord");
		expect((await as({ sessionToken: tgSession }).telegram.inventory.myProfile()).bio).not.toBe("vim do discord");
	});

	// what the design promises the giraê web: another platform value and nothing else
	test("a player of no platform works through the same routes", async () => {
		const platformId = crypto.randomUUID();
		const web = await fx.user({ displayName: "Test Player Web", platform: "web" as any, platformId });
		await UsersDB.addCoins(web.id, 100_000);
		const caller = as({ sessionToken: await PlayerSessionsDB.create("web" as any, platformId) });
		expect(await caller.telegram.cards.myDisplayName()).toBe("Test Player Web");
		expect((await caller.telegram.store.buyGiroTier()).ok).toBe(true);
		await caller.telegram.inventory.saveProfile({ bio: "sem plataforma" });
		expect((await caller.telegram.inventory.myProfile()).bio).toBe("sem plataforma");
	});

	test("a refused purchase says why from the balance now", async () => {
		expect(await as({ sessionToken: tgSession }).telegram.store.buyGiroTier()).toEqual({ ok: false, reason: "insufficient_funds" });
	});

	test("a banned discord player is refused on the next request", async () => {
		await UsersDB.setBanned(dc.id, true);
		expect(await refusal({ sessionToken: dcSession })).toBe("FORBIDDEN banned");
		await UsersDB.setBanned(dc.id, false);
	});

	test("an expired, ended or made-up session is expired", async () => {
		const old = (await PlayerSessionsDB.create("discord", discordId))!;
		await db.update(playerSessions).set({ expiresAt: sql`now() - interval '1 second'` })
			.where(eq(playerSessions.tokenHash, createHash("sha256").update(old).digest("hex")));
		expect(await refusal({ sessionToken: old })).toBe("UNAUTHORIZED expired");
		expect(await refusal({ sessionToken: "made-up" })).toBe("UNAUTHORIZED expired");
	});

	test("a player is never staff, whatever they came in with", async () => {
		for (const credentials of [{ sessionToken: dcSession }, { tmaInitData: initData(telegramId) }]) {
			expect(await caught(as(credentials).users.list({}))).toMatchObject({ code: "UNAUTHORIZED" });
		}
	});

	const staff = Object.keys(router._def.procedures).filter((path) => !path.startsWith("telegram."));
	test("there are staff routes to check", () => expect(staff.length).toBeGreaterThan(40));
	// a new router that forgets adminProcedure fails here
	test.each(staff)("%s refuses a player and someone signed out", async (path) => {
		for (const credentials of [{ sessionToken: dcSession }, {}]) {
			const call = path.split(".").reduce<any>((at, key) => at[key], as(credentials));
			expect(await caught(call())).toMatchObject({ code: "UNAUTHORIZED" });
		}
	});

	test("staff are never a player", async () => {
		expect(await refusal({ session: { id: "staff" }, user: { id: "staff" } })).toBe("UNAUTHORIZED signed_out");
	});
});
