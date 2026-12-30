import { afterAll, afterEach, beforeEach, describe, expect, mock, test } from "bun:test";
import { sign } from "@tma.js/init-data-node";
import { TestFixtures } from "../../../../../packages/tests";
import { db } from "@girae/database/index";
import { liveTickets } from "@girae/database/schemas/notifications";
import { linkedAccounts } from "@girae/database/schemas/users";
import { PlayerSessionsDB } from "@girae/database/playerSessions";
import { SettingsDB } from "@girae/database/settings";
import { UsersDB } from "@girae/database/users";
import { eq } from "drizzle-orm";

const TOKEN = "test-token-not-a-real-secret";
const env: Record<string, string | undefined> = {};
mock.module("$env/dynamic/private", () => ({ env }));
const { giveLiveTicket } = await import("./live");

const ORIGIN = "https://girae.io";

describe("the ticket for the live service", () => {
	const fx = new TestFixtures();
	beforeEach(async () => {
		for (const name of Object.keys(env)) delete env[name];
		Object.assign(env, { TELEGRAM_TOKEN: TOKEN, BETTER_AUTH_SECRET: "test", LIVE_URL: "wss://girae.io/live/websocket" });
		await SettingsDB.setLiveEnabled(true);
	});
	afterEach(() => SettingsDB.setLiveEnabled(false));
	afterAll(() => fx.cleanup());

	async function player() {
		const platformId = String(940_000_000_000 + Math.floor(Math.random() * 1e9));
		const { id } = await fx.user({ displayName: "Test Live Web", platform: "telegram", platformId });
		return { id, platformId, session: (await PlayerSessionsDB.create("telegram", platformId))! };
	}
	async function ask({ cookie, headers = {} }: { cookie?: string; headers?: Record<string, string> } = {}) {
		const url = new URL("/api/player/live", ORIGIN);
		const cookies = { get: (name: string) => (name === "__Host-girae_player" ? cookie : undefined) };
		const res = await giveLiveTicket({ url, cookies, request: new Request(url, { method: "POST", headers }) } as never);
		return { status: res.status, cache: res.headers.get("cache-control"), ...((await res.json()) as { state: string; url?: string; ticket?: string }) };
	}
	const ticketsOf = async (platformId: string) =>
		(await db.select({ session: liveTickets.sessionHash }).from(liveTickets).innerJoin(linkedAccounts, eq(linkedAccounts.id, liveTickets.linkedAccountId)).where(eq(linkedAccounts.platformId, platformId)));
	const ours = { origin: ORIGIN };

	test("goes to whoever is signed in, with the address and nothing about them", async () => {
		const p = await player();
		const got = await ask({ cookie: p.session, headers: ours });
		expect(got).toMatchObject({ status: 200, state: "ready", url: "wss://girae.io/live/websocket", cache: "no-store" });
		expect(got.ticket).toMatch(/^[\w-]{43}$/);
		expect(got.ticket).not.toBe(p.session);
		expect(Object.keys(got).sort()).toEqual(["cache", "state", "status", "ticket", "url"]);
		expect((await ticketsOf(p.platformId))[0]!.session).not.toBeNull();
	});

	test("isn't given to another site, to nobody, or to someone banned", async () => {
		const p = await player();
		expect(await ask({ cookie: p.session, headers: { origin: "https://evil.com" } })).toMatchObject({ status: 401, state: "signed_out" });
		expect(await ask({ cookie: p.session })).toMatchObject({ status: 401 });
		expect(await ask({ headers: ours })).toMatchObject({ status: 401, state: "signed_out" });
		expect(await ask({ cookie: "made-up", headers: ours })).toMatchObject({ status: 401, state: "expired" });
		await UsersDB.setBanned(p.id, true);
		expect(await ask({ cookie: p.session, headers: ours })).toMatchObject({ status: 401, state: "banned" });
		expect(await ticketsOf(p.platformId)).toEqual([]);
	});

	// someone else's cookie can be in the same browser
	test("inside telegram is for who telegram says, whatever the session is", async () => {
		const [me, other] = [await player(), await player()];
		const initData = sign({ user: { id: Number(me.platformId), first_name: "x" } }, TOKEN, new Date());
		expect(await ask({ cookie: other.session, headers: { "x-tma-init-data": initData, "x-player-session": other.session } })).toMatchObject({ state: "ready" });
		expect(await ticketsOf(me.platformId)).toEqual([{ session: null }]);
		expect(await ticketsOf(other.platformId)).toEqual([]);
	});

	test("doesn't exist while it's off or has no address", async () => {
		const p = await player();
		await SettingsDB.setLiveEnabled(false);
		expect(await ask({ cookie: p.session, headers: ours })).toMatchObject({ status: 404, state: "off" });
		await SettingsDB.setLiveEnabled(true);
		delete env.LIVE_URL;
		expect(await ask({ cookie: p.session, headers: ours })).toMatchObject({ status: 404, state: "off" });
	});

	test("asked for too many times, waits", async () => {
		const p = await player();
		const states = [];
		for (let i = 0; i < 11; i++) states.push((await ask({ cookie: p.session, headers: ours })).status);
		expect(states).toEqual([...Array(10).fill(200), 429]);
	});
});
