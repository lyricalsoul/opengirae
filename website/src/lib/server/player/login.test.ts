import { test, expect, describe, mock, beforeAll, afterAll, beforeEach } from "bun:test";
import { createHash } from "node:crypto";
import { exportJWK, generateKeyPair, SignJWT } from "jose";
import { sign } from "@tma.js/init-data-node";
import { TestFixtures } from "../../../../../packages/tests";
import { PlayerSessionsDB } from "@girae/database/playerSessions";
import { UsersDB } from "@girae/database/users";

const TOKEN = "test-token-not-a-real-secret";
const ENV = {
	TELEGRAM_TOKEN: TOKEN,
	BETTER_AUTH_SECRET: "test-secret-not-a-real-one",
	DISCORD_CLIENT_ID: "100000000000000001",
	DISCORD_CLIENT_SECRET: "discord-secret",
	DISCORD_ACTIVITY: "1",
	TELEGRAM_OIDC_CLIENT_ID: "12345",
	TELEGRAM_OIDC_CLIENT_SECRET: "telegram-secret",
};
const env: Record<string, string | undefined> = { ...ENV };
mock.module("#lib/server/env.ts", () => ({ env }));
const { startLogin, finishLogin } = await import("./oauth");
const { describeSession, signOut, signInActivity } = await import("./endpoints");
const { readCredentials } = await import("./request");

const ORIGIN = "https://girae.io";
const SESSION = "__Host-girae_player";
const FLOW = "__Host-girae_login";

type Jar = Map<string, string>;
function eventAt(path: string, { jar = new Map() as Jar, method = "GET", headers = {} as Record<string, string>, body = undefined as string | undefined, origin = ORIGIN } = {}) {
	const url = new URL(path, origin);
	const set: { name: string; options: any }[] = [];
	const cookies = {
		get: (name: string) => jar.get(name),
		set: (name: string, value: string, options: any) => { jar.set(name, value); set.push({ name, options }); },
		delete: (name: string) => { jar.delete(name); },
	};
	return { url, jar, set, cookies, request: new Request(url, { method, headers, body }), params: { provider: url.pathname.split("/")[3] } } as any;
}

async function locationOf(run: () => unknown): Promise<URL> {
	try {
		await run();
	} catch (e: any) {
		if (e?.location) return new URL(e.location, ORIGIN);
		throw e;
	}
	throw new Error("it didn't redirect");
}

describe("player sign-in", () => {
	const fx = new TestFixtures();
	const discordId = String(9_300_000_000_000_000_001n + BigInt(Math.floor(Math.random() * 1e12)));
	const telegramId = 930_000_000_000 + Math.floor(Math.random() * 1e9);
	const realFetch = globalThis.fetch;

	let userId: number;
	let key: CryptoKey, otherKey: CryptoKey, jwk: object;
	let challenge: string, nonce: string;
	// what the fake providers answer
	let discordSays: { id?: unknown; status?: number };
	let telegramSays: { claims: Record<string, unknown>; issuer?: string; audience?: string; expires?: number; key?: CryptoKey; unsigned?: boolean };
	let exchanges: URLSearchParams[];

	async function idToken(): Promise<string> {
		const { claims, issuer = "https://oauth.telegram.org", audience = "12345", expires = 600, unsigned } = telegramSays;
		const now = Math.floor(Date.now() / 1000);
		if (unsigned) {
			const part = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
			return `${part({ alg: "none" })}.${part({ ...claims, iss: issuer, aud: audience, iat: now, exp: now + expires })}.`;
		}
		return new SignJWT(claims).setProtectedHeader({ alg: "RS256", kid: "test" }).setIssuer(issuer).setAudience(audience)
			.setIssuedAt(now).setExpirationTime(now + expires).sign(telegramSays.key ?? key);
	}

	beforeAll(async () => {
		const pair = await generateKeyPair("RS256");
		key = pair.privateKey;
		otherKey = (await generateKeyPair("RS256")).privateKey;
		jwk = { ...(await exportJWK(pair.publicKey)), kid: "test", alg: "RS256" };

		globalThis.fetch = (async (input: any, init: any = {}) => {
			const url = String(input instanceof Request ? input.url : input);
			if (url === "https://oauth.telegram.org/.well-known/jwks.json") return Response.json({ keys: [jwk] });
			if (url === "https://oauth.telegram.org/token" || url === "https://discord.com/api/oauth2/token") {
				const body = new URLSearchParams(init.body);
				exchanges.push(body);
				const verifier = body.get("code_verifier");
				if (verifier && createHash("sha256").update(verifier).digest("base64url") !== challenge) return Response.json({ error: "invalid_grant" }, { status: 400 });
				if (url.includes("telegram")) return Response.json({ id_token: await idToken() });
				if (discordSays.status) return Response.json({}, { status: discordSays.status, headers: { "retry-after": "0.01" } });
				return Response.json({ access_token: "access" });
			}
			if (url === "https://discord.com/api/users/@me") return Response.json({ id: discordSays.id });
			return realFetch(input, init);
		}) as typeof fetch;

		userId = (await fx.user({ displayName: "Test Sign In", platform: "discord", platformId: discordId })).id;
		await fx.user({ displayName: "Test Sign In Tg", platform: "telegram", platformId: String(telegramId) });
	});
	afterAll(async () => {
		globalThis.fetch = realFetch;
		await fx.cleanup();
	});
	beforeEach(() => {
		for (const name of Object.keys(env)) delete env[name];
		Object.assign(env, ENV);
		discordSays = { id: discordId };
		telegramSays = { claims: { id: telegramId, sub: "1234123412341234123" } };
		exchanges = [];
	});

	async function begin(provider: string, query = "", jar: Jar = new Map()) {
		const event = eventAt(`/api/player/${provider}/start${query}`, { jar });
		const to = await locationOf(() => startLogin(event));
		challenge = to.searchParams.get("code_challenge")!;
		nonce = to.searchParams.get("nonce")!;
		return { to, jar, event, state: to.searchParams.get("state")! };
	}

	async function signIn(provider: string, query = "", jar: Jar = new Map()) {
		const { state } = await begin(provider, query, jar);
		const event = eventAt(`/api/player/${provider}/callback?code=the-code&state=${state}`, { jar });
		return { to: await locationOf(() => finishLogin(event)), jar, event };
	}

	const outcome = (to: URL) => to.searchParams.get("login");
	const whoIs = async (jar: Jar) => (jar.has(SESSION) ? (await PlayerSessionsDB.resolve(jar.get(SESSION)!))?.platformId : undefined);

	describe("starting", () => {
		test("discord is asked only who they are, with PKCE", async () => {
			const { to } = await begin("discord");
			expect(to.origin + to.pathname).toBe("https://discord.com/oauth2/authorize");
			expect(Object.fromEntries(to.searchParams)).toMatchObject({ scope: "identify", code_challenge_method: "S256", redirect_uri: `${ORIGIN}/api/player/discord/callback` });
		});

		test("telegram isn't asked for the phone", async () => {
			const { to } = await begin("telegram");
			expect(to.origin + to.pathname).toBe("https://oauth.telegram.org/auth");
			expect(to.searchParams.get("scope")).toBe("openid profile");
		});

		test("each start has its own state", async () => {
			expect((await begin("discord")).state).not.toBe((await begin("discord")).state);
		});

		test("the flow cookie is locked down", async () => {
			const { event } = await begin("discord");
			expect(event.set[0]).toMatchObject({ name: FLOW, options: { httpOnly: true, secure: true, sameSite: "lax", path: "/", maxAge: 600 } });
		});

		for (const provider of ["nope", "__proto__", "constructor", "toString"]) {
			test(`no provider called ${provider}`, async () => {
				expect(startLogin(eventAt(`/api/player/${provider}/start`)).status).toBe(404);
			});
		}

		test("a provider without its secret is off", async () => {
			delete env.TELEGRAM_OIDC_CLIENT_SECRET;
			expect(startLogin(eventAt("/api/player/telegram/start")).status).toBe(404);
		});
	});

	describe("coming back", () => {
		test("discord signs in the account that plays", async () => {
			const { to, jar, event } = await signIn("discord");
			expect(outcome(to)).toBe("done");
			expect(await whoIs(jar)).toBe(discordId);
			expect(event.set.find((c: any) => c.name === SESSION).options).toMatchObject({ httpOnly: true, secure: true, sameSite: "lax", path: "/" });
			expect(jar.has(FLOW)).toBe(false);
		});

		test("telegram signs in by the id claim, not by sub", async () => {
			const { to, jar } = await signIn("telegram");
			expect(outcome(to)).toBe("done");
			expect(await whoIs(jar)).toBe(String(telegramId));
		});

		test("a numeric id sent as text works too", async () => {
			telegramSays.claims = { id: String(telegramId) };
			expect(await whoIs((await signIn("telegram")).jar)).toBe(String(telegramId));
		});

		test("never played gets no session and no account", async () => {
			discordSays.id = "999999999999999999";
			const { to, jar } = await signIn("discord");
			expect(outcome(to)).toBe("never_played");
			expect(jar.has(SESSION)).toBe(false);
			expect(await UsersDB.getUserByPlatformAccount("discord", "999999999999999999")).toBeUndefined();
		});

		test("signing in again ends the session it replaces", async () => {
			const jar: Jar = new Map();
			await signIn("discord", "", jar);
			const first = jar.get(SESSION)!;
			await signIn("discord", "", jar);
			expect(await PlayerSessionsDB.resolve(first)).toBeNull();
			expect(await whoIs(jar)).toBe(discordId);
		});

		test("goes back to the screen that was asked", async () => {
			const { to } = await signIn("discord", "?id=troca_12&tab=leilao");
			expect(Object.fromEntries(to.searchParams)).toMatchObject({ id: "troca_12", tab: "leilao" });
		});

		test("carries nothing else through", async () => {
			const { to } = await signIn("discord", "?next=https://evil.example&id=%2F%2Fevil.example&tab=javascript:alert(1)&login=done");
			expect(to.origin + to.pathname).toBe(`${ORIGIN}/app`);
			expect([...to.searchParams.keys()].sort()).toEqual(["login", "with"]);
		});

		test("started on /beta, it ends on /beta in the same language, signed in or not", async () => {
			expect((await signIn("discord", "?beta=en")).to.href).toBe(`${ORIGIN}/en/beta/girar`);
			discordSays.id = "999999999999999999";
			const { to } = await signIn("discord", "?beta=pt");
			expect(to.pathname).toBe("/beta/entrar");
			expect(outcome(to)).toBe("never_played");
			expect((await signIn("discord", "?beta=https://evil.example")).to.pathname).toBe("/app");
		});

		test("saying no is a cancel", async () => {
			const { jar, state } = await begin("discord");
			const to = await locationOf(() => finishLogin(eventAt(`/api/player/discord/callback?error=access_denied&state=${state}`, { jar })));
			expect(outcome(to)).toBe("cancelled");
			expect(exchanges).toHaveLength(0);
		});

		test("a callback can't be played twice", async () => {
			const { jar, state } = await begin("discord");
			const callback = () => locationOf(() => finishLogin(eventAt(`/api/player/discord/callback?code=c&state=${state}`, { jar })));
			expect(outcome(await callback())).toBe("done");
			expect(outcome(await callback())).toBe("failed");
		});
	});

	describe("attacks on the callback", () => {
		const refused = async (path: string, jar: Jar) => {
			const to = await locationOf(() => finishLogin(eventAt(path, { jar })));
			expect(outcome(to)).toBe("failed");
			expect(jar.has(SESSION)).toBe(false);
			expect(exchanges).toHaveLength(0);
		};

		test("someone else's link, in a browser that didn't start it", async () => {
			const { state } = await begin("discord");
			await refused(`/api/player/discord/callback?code=c&state=${state}`, new Map());
		});

		test("another state", async () => {
			const { jar } = await begin("discord");
			await refused("/api/player/discord/callback?code=c&state=other", jar);
		});

		test("no state", async () => {
			const { jar } = await begin("discord");
			await refused("/api/player/discord/callback?code=c", jar);
		});

		test("a cookie edited to match", async () => {
			const { jar } = await begin("discord");
			const [body, signature] = jar.get(FLOW)!.split(".");
			const edited = { ...JSON.parse(Buffer.from(body!, "base64url").toString()), state: "mine" };
			jar.set(FLOW, `${Buffer.from(JSON.stringify(edited)).toString("base64url")}.${signature}`);
			await refused("/api/player/discord/callback?code=c&state=mine", jar);
		});

		for (const junk of ["x", "x.y", ".", "e30.AAAA"]) {
			test(`a junk cookie (${junk})`, () => refused("/api/player/discord/callback?code=c&state=s", new Map([[FLOW, junk]])));
		}

		test("one provider's flow finished on the other", async () => {
			const { jar, state } = await begin("discord");
			await refused(`/api/player/telegram/callback?code=c&state=${state}`, jar);
		});

		test("after 10 minutes", async () => {
			const { jar, state } = await begin("discord");
			const now = Date.now;
			Date.now = () => now() + 11 * 60_000;
			try {
				await refused(`/api/player/discord/callback?code=c&state=${state}`, jar);
			} finally {
				Date.now = now;
			}
		});
	});

	describe("what telegram could send", () => {
		const cases: [string, () => void][] = [
			["another key", () => { telegramSays.key = otherKey }],
			["no signature", () => { telegramSays.unsigned = true }],
			["another issuer", () => { telegramSays.issuer = "https://evil.example" }],
			["another bot's audience", () => { telegramSays.audience = "999" }],
			["an expired token", () => { telegramSays.expires = -120 }],
			["another nonce", () => { telegramSays.claims.nonce = "other" }],
			["only sub, even when it is a player's id", () => { telegramSays.claims = { sub: String(telegramId) } }],
			["an id too big to be a user's", () => { telegramSays.claims.id = "1234123412341234123" }],
			["a negative id", () => { telegramSays.claims.id = -telegramId }],
			["a fraction", () => { telegramSays.claims.id = telegramId + 0.5 }],
			["an id with spaces", () => { telegramSays.claims.id = ` ${telegramId}` }],
			["an id in hex", () => { telegramSays.claims.id = `0x${telegramId.toString(16)}` }],
		];
		for (const [what, change] of cases) {
			test(`${what} fails`, async () => {
				change();
				const { to, jar } = await signIn("telegram");
				expect(outcome(to)).toBe("failed");
				expect(jar.has(SESSION)).toBe(false);
			});
		}

		test("the right nonce sent back works", async () => {
			const { jar, state } = await begin("telegram");
			telegramSays.claims.nonce = nonce;
			expect(outcome(await locationOf(() => finishLogin(eventAt(`/api/player/telegram/callback?code=c&state=${state}`, { jar }))))).toBe("done");
		});
	});

	describe("what discord could send", () => {
		for (const id of [undefined, 123456789012345680, "abc", "1", "123456789012345678 OR 1=1"]) {
			test(`the id ${JSON.stringify(id)} fails`, async () => {
				discordSays.id = id;
				expect(outcome((await signIn("discord")).to)).toBe("failed");
			});
		}

		test("an error fails", async () => {
			discordSays.status = 500;
			expect(outcome((await signIn("discord")).to)).toBe("failed");
		});

		test("after a 429 it waits before asking again", async () => {
			discordSays.status = 429;
			expect(outcome((await signIn("discord")).to)).toBe("failed");
			discordSays = { id: discordId };
			expect(outcome((await signIn("discord")).to)).toBe("failed");
			expect(exchanges).toHaveLength(1);
			await Bun.sleep(30);
			expect(outcome((await signIn("discord")).to)).toBe("done");
		});
	});

	describe("inside discord", () => {
		const post = (body: string) => signInActivity(eventAt("/api/player/discord/activity", { method: "POST", body }));

		test("a code becomes a token, in the body and in no cookie", async () => {
			const event = eventAt("/api/player/discord/activity", { method: "POST", body: JSON.stringify({ code: "activity-code" }) });
			const res = await signInActivity(event);
			const { state, token } = await res.json();
			expect(state).toBe("signed_in");
			expect((await PlayerSessionsDB.resolve(token))?.platformId).toBe(discordId);
			expect(event.set).toHaveLength(0);
			expect(res.headers.get("cache-control")).toBe("no-store");
			expect(exchanges[0]!.has("redirect_uri")).toBe(false);
		});

		test("never played", async () => {
			discordSays.id = "999999999999999999";
			expect(await (await post('{"code":"activity-code"}')).json()).toEqual({ state: "never_played" });
		});

		for (const body of ["", "null", "[]", "{}", '{"code":5}', '{"code":"has spaces in it"}']) {
			test(`refuses ${body || "an empty body"} without asking discord`, async () => {
				expect((await post(body)).status).toBe(400);
				expect(exchanges).toHaveLength(0);
			});
		}

		test("is off until activities are turned on", async () => {
			delete env.DISCORD_ACTIVITY;
			expect((await post('{"code":"activity-code"}')).status).toBe(404);
		});
	});

	describe("credentials", () => {
		const jar = () => new Map([[SESSION, "cookie-token"]]);
		const read = (method: string, headers: Record<string, string> = {}) => readCredentials(eventAt("/trpc/x", { jar: jar(), method, headers }));

		test("a cookie reads", () => expect(read("GET").sessionToken).toBe("cookie-token"));
		test("a cookie writes from our own page", () => expect(read("POST", { origin: ORIGIN }).sessionToken).toBe("cookie-token"));
		for (const origin of ["https://cdn.girae.io", "https://girae.io.evil.example", "http://girae.io", "null", ""]) {
			test(`a cookie doesn't write from "${origin}"`, () => expect(read("POST", origin ? { origin } : {}).sessionToken).toBeUndefined());
		}
		test("a header writes from anywhere: no other page can set one", () => expect(read("POST", { "x-player-session": "header-token" }).sessionToken).toBe("header-token"));
		test("init data leaves the cookie out", () => expect(read("GET", { "x-tma-init-data": "data" }).sessionToken).toBeNull());
		test("plain http drops the prefix browsers would refuse", () => {
			const local = eventAt("/trpc/x", { origin: "http://localhost:5173", jar: new Map([["girae_player", "local"]]) });
			expect(readCredentials(local).sessionToken).toBe("local");
		});
	});

	describe("session and sign out", () => {
		const session = async (jar: Jar, headers: Record<string, string> = {}) => (await describeSession(eventAt("/api/player/session", { jar, headers }))).json();
		const leave = (jar: Jar, query = "", origin = ORIGIN) => signOut(eventAt(`/api/player/logout${query}`, { jar, method: "POST", headers: { origin } }));

		test("says who, with their own id, and nothing more about them", async () => {
			const { jar } = await signIn("discord");
			expect(await session(jar)).toEqual({ state: "ready", platform: "discord", id: userId, name: "Test Sign In", language: null });
		});

		test("signed out and expired differ", async () => {
			expect(await session(new Map())).toEqual({ state: "signed_out" });
			expect(await session(new Map([[SESSION, "gone"]]))).toEqual({ state: "expired" });
		});

		test("a ban is told once, then the browser is signed out", async () => {
			const { jar } = await signIn("discord");
			await UsersDB.setBanned(userId, true, "Conta falsa.");
			try {
				expect(await session(jar)).toEqual({ state: "banned", message: "Conta falsa.", language: null });
				expect(await session(jar)).toEqual({ state: "signed_out" });
			} finally {
				await UsersDB.setBanned(userId, false);
			}
		});

		test("telegram's init data is told about a ban every time", async () => {
			const { id } = await fx.user({ displayName: "Test Sign In Banned", platform: "telegram", platformId: String(telegramId + 1) });
			await UsersDB.setBanned(id, true);
			const headers = { "x-tma-init-data": sign({ user: { id: telegramId + 1, first_name: "T" } } as any, TOKEN, new Date()) };
			expect((await session(new Map(), headers)).state).toBe("banned");
			expect((await session(new Map(), headers)).state).toBe("banned");
		});

		test("signing out ends only this one", async () => {
			const [here, there] = [(await signIn("discord")).jar, (await signIn("discord")).jar];
			const token = here.get(SESSION)!;
			await leave(here);
			expect(here.has(SESSION)).toBe(false);
			expect(await PlayerSessionsDB.resolve(token)).toBeNull();
			expect(await whoIs(there)).toBe(discordId);
		});

		test("on all devices ends the others", async () => {
			const [here, there] = [(await signIn("discord")).jar, (await signIn("discord")).jar];
			await leave(here, "?everywhere");
			expect(await whoIs(there)).toBeUndefined();
		});

		test("another site can't sign someone out", async () => {
			const { jar } = await signIn("discord");
			expect((await leave(jar, "?everywhere", "https://cdn.girae.io")).status).toBe(403);
			expect(await whoIs(jar)).toBe(discordId);
		});
	});
});
