import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, mock, spyOn, test } from "bun:test";
import { randomBytes } from "node:crypto";
import { eq, like, sql } from "drizzle-orm";
import { TestFixtures, deleteCascade } from "../../../../../../packages/tests";
import { db } from "@girae/database/index";
import { PlayerSessionsDB } from "@girae/database/playerSessions";
import { cards } from "@girae/database/schemas/cards";
import { webAccounts, webFirstCards, webLoginCodes, webPendingSessions } from "@girae/database/schemas/webAccounts";
import { CODE_ATTEMPTS } from "@girae/database/webAccountRules";
import { SettingsDB } from "@girae/database/settings";
import { WebAccountsDB } from "@girae/database/webAccounts";
import { UsersDB } from "@girae/database/users";

const ENV = { BETTER_AUTH_SECRET: "test-secret-not-a-real-one", TELEGRAM_TOKEN: "t", ADDRESS_HEADER: "cf-connecting-ip", ORIGIN: "https://girae.io" };
const env: Record<string, string | undefined> = { ...ENV };
mock.module("#lib/server/env.ts", () => ({ env }));
const web = await import("./endpoints");
const { BROWSER_TRAITS, keyed, networkOf } = await import("./signals");
const { describeSession } = await import("../endpoints");
const { createCaller } = await import("../../../trpc/router");

const ORIGIN = "https://girae.io";
const AGENT = "Mozilla/5.0 (Windows NT 10.0) Chrome/140.0 Safari/537.36";
const letters = (n: number) => [...randomBytes(n)].map((b) => String.fromCharCode(97 + (b % 26))).join("");
const RUN = letters(10);

type Jar = Map<string, string>;
// one person's browser: its cookies, its address and what it says about itself
function browser(over: { ip?: string; zone?: string } = {}) {
	const jar: Jar = new Map();
	const ip = over.ip ?? `10.${randomBytes(3).join(".")}`;
	const traits = { ...Object.fromEntries(BROWSER_TRAITS.map((t) => [t, t])), zone: over.zone ?? letters(8) };
	const set: { name: string; options: any }[] = [];
	const event = (body: unknown, { origin = ORIGIN as string | null, type = "application/json" as string | null } = {}) => {
		const headers: Record<string, string> = { "user-agent": AGENT, "accept-language": "pt-BR" };
		if (origin) headers.origin = origin;
		if (type) headers["content-type"] = type;
		return {
			url: new URL("/api/player/web/x", ORIGIN), getClientAddress: () => ip,
			request: new Request(`${ORIGIN}/api/player/web/x`, { method: "POST", headers, body: typeof body === "string" ? body : JSON.stringify(body) }),
			cookies: {
				get: (name: string) => jar.get(name),
				set: (name: string, value: string, options: any) => { jar.set(name, value); set.push({ name, options }); },
				delete: (name: string) => { jar.delete(name); },
			},
		} as any;
	};
	const post = async (run: (e: any) => Promise<Response>, body: object = {}, options?: object): Promise<Record<string, any>> => {
		const res = await run(event({ browser: traits, ...body }, options));
		return { status: res.status, cache: res.headers.get("cache-control"), ...((await res.json()) as Record<string, any>) };
	};
	return { jar, ip, set, traits, event, post };
}

describe("accounts made on the site", () => {
	const fx = new TestFixtures();
	const realFetch = globalThis.fetch;
	const ips = new Set<string>();
	let mails: { to: string[]; subject: string; text: string }[];
	let mailStatus: number;
	let signUpsWere: boolean;
	const visitor = (over?: { ip?: string; zone?: string }) => { const b = browser(over); ips.add(b.ip); return b; };
	const newEmail = () => `${letters(12)}@${RUN}.test.com`;
	const codeFor = (email: string) => mails.filter((m) => m.to[0] === email).at(-1)?.subject.match(/\d{6}/)![0]!;

	beforeAll(async () => {
		signUpsWere = await SettingsDB.areWebSignUpsEnabled();
		await SettingsDB.setWebSignUpsEnabled(true);
		const subcategoryId = (await fx.subcategory({ categoryId: (await fx.category({ name: `Test Web Site ${RUN}` })).id, name: `Test Web Site Sub ${RUN}` })).id;
		for (let i = 0; i < 8; i++) {
			const { id } = await fx.card({ name: `Test Web Site Card ${RUN} ${i}`, subcategoryId });
			await db.update(cards).set({ imageUrl: `https://cdn.girae.io/site-${i}.jpg` }).where(eq(cards.id, id));
		}
	});
	beforeEach(async () => {
		mails = [];
		mailStatus = 200;
		for (const name of Object.keys(env)) delete env[name];
		Object.assign(env, ENV);
		Object.assign(process.env, { MAIL_API_KEY: "key", MAIL_FROM: "oi@girae.io", MAIL_API_URL: "https://mail.test/send" });
		globalThis.fetch = (async (url: any, init: any) => {
			if (String(url) !== "https://mail.test/send") return realFetch(url, init);
			if (mailStatus === 200) mails.push(JSON.parse(init.body));
			return new Response("{}", { status: mailStatus });
		}) as typeof fetch;
	});
	afterEach(async () => {
		globalThis.fetch = realFetch;
		Object.assign(env, ENV);
		Object.assign(process.env, { MAIL_API_KEY: "", MAIL_FROM: "", MAIL_API_URL: "" });
		for (const { id } of await db.select({ id: webAccounts.id }).from(webAccounts).where(like(webAccounts.email, `%@${RUN}.test.com`))) {
			const player = await UsersDB.findAccount("web", id);
			if (player) await deleteCascade("users", sql`id = ${player.id}`);
		}
		for (const ip of ips) await db.delete(webFirstCards).where(eq(webFirstCards.networkHash, keyed("network", networkOf(ip))));
		ips.clear();
		await db.delete(webAccounts).where(like(webAccounts.email, `%@${RUN}.test.com`));
		await db.delete(webLoginCodes).where(like(webLoginCodes.email, `%@${RUN}.test.com`));
	});
	afterAll(async () => {
		await SettingsDB.setWebSignUpsEnabled(signUpsWere);
		await fx.cleanup();
	});

	const account = (email: string) => db.select().from(webAccounts).where(eq(webAccounts.email, email)).then((r) => r[0]!);
	const canAskAgain = (email: string) => db.update(webLoginCodes).set({ createdAt: sql`now() - interval '2 minutes'` }).where(eq(webLoginCodes.email, email));
	const chosen = () => ({ adult: true, handle: `t${randomBytes(6).toString("hex")}` });
	async function signUp(me = visitor(), email = newEmail(), name = "Bia") {
		await me.post(web.requestCode, { email });
		expect(await me.post(web.checkCode, { code: codeFor(email) })).toMatchObject({ state: "new" });
		expect(await me.post(web.signUp, { ...chosen(), name })).toMatchObject({ state: "pending" });
		return { me, email, id: (await account(email)).id };
	}
	async function signIn(email: string, me = visitor()) {
		await canAskAgain(email);
		await me.post(web.requestCode, { email });
		return { me, got: await me.post(web.checkCode, { code: codeFor(email) }) };
	}

	test("from the first card to playing", async () => {
		const me = visitor(), email = newEmail();
		const { card } = await me.post(web.drawFirstCard);
		expect(card.imageUrl).toStartWith("https://cdn.girae.io/");
		await signUp(me, email, "  Bia  ");
		expect(await me.post(web.readStatus)).toMatchObject({ state: "pending", name: "Bia", email, card: { id: card.id } });
		// there is no player yet, so there is nothing to be signed in to
		expect(me.jar.has("__Host-girae_player")).toBe(false);

		await WebAccountsDB.approve((await account(email)).id, "staff", 1);
		expect(await me.post(web.readStatus)).toMatchObject({ state: "in", card: { id: card.id } });
		// and only the first time
		expect(((await signIn(email)).got as { card?: unknown }).card).toBeUndefined();
		expect(me.jar.has("__Host-girae_pending")).toBe(false);
		const session = await (await describeSession({ ...me.event({}), request: new Request(`${ORIGIN}/api/player/session`) } as any)).json();
		expect(session).toMatchObject({ state: "ready", platform: "web", name: "Bia" });
	});

	describe("the first card", () => {
		test("is the same after reloading, clearing everything or opening a private window", async () => {
			const me = visitor();
			const { card } = await me.post(web.drawFirstCard);
			for (let i = 0; i < 3; i++) expect((await me.post(web.drawFirstCard)).card.id).toBe(card.id);
			for (let i = 0; i < 3; i++) { me.jar.clear(); expect((await me.post(web.drawFirstCard)).card.id).toBe(card.id); }
		});

		test("isn't in the cookie, and changing the cookie doesn't change it", async () => {
			const me = visitor();
			const { card } = await me.post(web.drawFirstCard);
			const cookie = me.jar.get("__Host-girae_card")!;
			expect(cookie).toMatch(/^[\w-]{43}$/);
			expect(Buffer.from(cookie, "base64url").toString()).not.toContain(String(card.id));
			for (const forged of [String(card.id + 1), "x".repeat(43), Buffer.from(JSON.stringify({ card: card.id + 1 })).toString("base64url"), "' OR 1=1 --"]) {
				me.jar.set("__Host-girae_card", forged);
				expect((await me.post(web.drawFirstCard)).card.id).toBe(card.id);
			}
		});

		test("what the page sends can't choose it", async () => {
			const me = visitor();
			const { card } = await me.post(web.drawFirstCard, { card: 1, cardId: 1, firstCardId: 1 });
			const { email } = await signUp(me);
			expect((await account(email)).firstCardId).toBe(card.id);
			const other = visitor(), mail = newEmail();
			await other.post(web.drawFirstCard);
			await other.post(web.requestCode, { email: mail });
			await other.post(web.checkCode, { code: codeFor(mail) });
			await other.post(web.signUp, { ...chosen(), name: "Bia", firstCardId: 1, cardId: 1, status: "approved", email: "outra@exemplo.com" });
			expect(await account(mail)).toMatchObject({ status: "pending", email: mail });
		});
	});

	describe("requests from anywhere else", () => {
		const RUNS = { card: web.drawFirstCard, code: web.requestCode, verify: web.checkCode, signup: web.signUp, handle: web.checkHandle, status: web.readStatus, leave: web.leave };
		test.each(Object.keys(RUNS))("%s only takes json from our own page", async (name) => {
			const run = RUNS[name as keyof typeof RUNS], me = visitor();
			const body = { email: newEmail(), code: "123456", name: "Bia" };
			for (const options of [{ origin: null }, { origin: "https://evil.com" }, { origin: "https://cdn.girae.io" }, { origin: "null" }, { type: "text/plain" }, { type: null }, { type: "application/x-www-form-urlencoded" }])
				expect(await me.post(run, body, options)).toMatchObject({ status: 400, state: "invalid" });
			for (const raw of ["", "[]", "null", "5", "{", `{"a":"${"x".repeat(5000)}"}`]) expect((await run(me.event(raw))).status).toBe(400);
			expect(me.jar.size).toBe(0);
			expect(mails).toHaveLength(0);
		});

		test("nothing is kept by a cache, and cookies are locked down", async () => {
			const me = visitor();
			await me.post(web.drawFirstCard);
			const { cache } = await me.post(web.requestCode, { email: newEmail() });
			expect(cache).toBe("no-store");
			expect(me.set.length).toBeGreaterThan(2);
			for (const { name, options } of me.set) {
				expect(name).toStartWith("__Host-");
				expect(options).toMatchObject({ httpOnly: true, secure: true, sameSite: "lax", path: "/" });
			}
		});
	});

	describe("the code", () => {
		test("answers the same for an email with an account and one without", async () => {
			const { email } = await signUp();
			await canAskAgain(email);
			const strip = ({ cache, ...rest }: any) => rest;
			expect(strip(await visitor().post(web.requestCode, { email }))).toEqual(strip(await visitor().post(web.requestCode, { email: newEmail() })));
		});

		test("a stolen code is no use in another browser", async () => {
			const { email } = await signUp();
			await canAskAgain(email);
			await visitor().post(web.requestCode, { email });
			const thief = visitor();
			expect(await thief.post(web.checkCode, { code: codeFor(email) })).toMatchObject({ state: "gone" });
			await thief.post(web.requestCode, { email: newEmail() });
			expect((await thief.post(web.checkCode, { code: codeFor(email) })).state).not.toBe("in");
		});

		test("someone else guessing doesn't break the code I got", async () => {
			const me = visitor(), email = newEmail();
			await me.post(web.requestCode, { email });
			const mine = codeFor(email);
			const attacker = visitor();
			await canAskAgain(email);
			await attacker.post(web.requestCode, { email });
			for (let i = 0; i < CODE_ATTEMPTS + 2; i++) await attacker.post(web.checkCode, { code: "000000" });
			expect(await me.post(web.checkCode, { code: mine })).toMatchObject({ state: "new" });
		});

		test("a few wrong guesses end it", async () => {
			const me = visitor(), email = newEmail();
			await me.post(web.requestCode, { email });
			const right = codeFor(email), wrong = right === "111111" ? "222222" : "111111";
			for (let left = CODE_ATTEMPTS - 1; left >= 0; left--) expect(await me.post(web.checkCode, { code: wrong })).toMatchObject({ state: "wrong", left });
			expect(await me.post(web.checkCode, { code: right })).toMatchObject({ state: "gone" });
		});

		test("is written by people, so spaces are fine and anything else isn't", async () => {
			const me = visitor(), email = newEmail();
			await me.post(web.requestCode, { email });
			const code = codeFor(email);
			for (const bad of ["", "12345", "1234567", "abcdef", 123456, null, ["123456"], "１２３４５６"]) expect((await me.post(web.checkCode, { code: bad as any })).status).toBe(400);
			expect(await me.post(web.checkCode, { code: ` ${code.slice(0, 3)} ${code.slice(3)} ` })).toMatchObject({ state: "new" });
		});

		test("asking twice in a minute sends one", async () => {
			const email = newEmail();
			await visitor().post(web.requestCode, { email });
			expect(await visitor().post(web.requestCode, { email: email.toUpperCase() })).toMatchObject({ status: 429, state: "wait" });
			expect(mails).toHaveLength(1);
		});

		test.each(["bia", "bia@exemplo.com\r\nBcc: x@y.com", "a@b.com,c@d.com", { x: 1 }, 5])("%p gets no email", async (email) => {
			expect(await visitor().post(web.requestCode, { email: email as any })).toMatchObject({ state: "bad_email" });
			expect(mails).toHaveLength(0);
		});

		test("says so when the mail service doesn't take it", async () => {
			mailStatus = 500;
			expect(await visitor().post(web.requestCode, { email: newEmail() })).toMatchObject({ status: 502, state: "not_sent" });
		});

		test("isn't stored anywhere it can be read", async () => {
			const me = visitor(), email = newEmail();
			await me.post(web.requestCode, { email });
			const [row] = await db.select().from(webLoginCodes).where(eq(webLoginCodes.email, email));
			expect(JSON.stringify(row)).not.toContain(codeFor(email));
			expect(JSON.stringify(row)).not.toContain(me.jar.get("__Host-girae_code")!);
			expect(JSON.stringify(row)).not.toContain(me.ip);
		});
	});

	describe("signing up", () => {
		test("can't skip the code", async () => {
			const me = visitor(), email = newEmail();
			expect(await me.post(web.signUp, { ...chosen(), name: "Bia", email })).toMatchObject({ state: "unverified" });
			await me.post(web.requestCode, { email });
			expect(await me.post(web.signUp, { ...chosen(), name: "Bia", email })).toMatchObject({ state: "unverified" });
			expect(await account(email)).toBeUndefined();
		});

		test("the @ is checked for whoever proved their email, and one that is taken doesn't cost the code", async () => {
			const me = visitor(), email = newEmail(), taken = chosen().handle, mine = chosen().handle;
			await fx.user({ displayName: "Test Web Taken" }).then(({ id }) => UsersDB.setHandle(id, taken));
			expect(await me.post(web.checkHandle, { handle: taken })).toMatchObject({ state: "unverified" });
			await me.post(web.requestCode, { email });
			expect(await me.post(web.checkHandle, { handle: taken })).toMatchObject({ state: "unverified" });
			await me.post(web.checkCode, { code: codeFor(email) });
			expect(await me.post(web.checkHandle, { handle: `@${taken.toUpperCase()}` })).toMatchObject({ state: "taken" });
			expect(await me.post(web.checkHandle, { handle: mine })).toMatchObject({ state: "free" });
			for (const handle of ["ab", "joão", "girae", "x".repeat(21), 5, null]) expect(await me.post(web.signUp, { adult: true, name: "Bia", handle })).toMatchObject({ state: "bad_handle" });
			for (const adult of [undefined, false, "true"]) expect(await me.post(web.signUp, { adult, name: "Bia", handle: mine })).toMatchObject({ state: "too_young" });
			const refused = await me.post(web.signUp, { adult: true, name: "Bia", handle: taken }) as unknown as { state: string; others: string[] };
			expect(refused).toMatchObject({ state: "taken" });
			expect(refused.others).toHaveLength(3);
			expect(await me.post(web.signUp, { adult: true, name: "Bia", handle: mine })).toMatchObject({ state: "pending" });
			expect(await me.post(web.readStatus)).toMatchObject({ handle: mine });
		});

		test("a name nobody could read, or that hides something", async () => {
			const me = visitor(), email = newEmail();
			await me.post(web.requestCode, { email });
			await me.post(web.checkCode, { code: codeFor(email) });
			for (const name of ["", "   ", "x".repeat(25), "x".repeat(300), 5, null]) expect(await me.post(web.signUp, { ...chosen(), name: name as any })).toMatchObject({ state: "bad_name" });
			// and it didn't cost the code
			expect(await me.post(web.signUp, { ...chosen(), name: "Bia" })).toMatchObject({ state: "pending" });
		});

		test("a waiting or refused account can't reach any route of the game", async () => {
			const { me, id } = await signUp();
			const cookies = [...me.jar.values()];
			const check = async () => {
				for (const sessionToken of cookies) expect(await createCaller({ sessionToken } as any).telegram.store.balance().catch((e: any) => e.message)).toBe("expired");
			};
			await check();
			await WebAccountsDB.reject(id, "staff");
			await check();
			expect(await me.post(web.readStatus)).toMatchObject({ state: "rejected" });
		});

		test("signing in again on another browser shows how it is going", async () => {
			const { email, id } = await signUp();
			expect((await signIn(email)).got).toMatchObject({ state: "pending" });
			await WebAccountsDB.approve(id, "staff", 1);
			const { me, got } = await signIn(email);
			expect(got).toMatchObject({ state: "in" });
			expect((await PlayerSessionsDB.resolve(me.jar.get("__Host-girae_player")!))!.platformId).toBe(id);
		});

		test("a banned player gets in only to be told", async () => {
			const { email, id } = await signUp();
			await WebAccountsDB.approve(id, "staff", 1);
			await UsersDB.setBanned((await UsersDB.findAccount("web", id))!.id, true);
			const { me } = await signIn(email);
			const said = await createCaller({ sessionToken: me.jar.get("__Host-girae_player") } as any).telegram.store.balance().catch((e: any) => e.message);
			expect(said).toBe("banned");
		});

		test("leaving ends it on the server too", async () => {
			const { me } = await signUp();
			const token = me.jar.get("__Host-girae_pending")!;
			await me.post(web.leave);
			me.jar.set("__Host-girae_pending", token);
			expect(await me.post(web.readStatus)).toMatchObject({ state: "signed_out" });
		});

		test("a pending session isn't a player's, and the other way around", async () => {
			const { me, id } = await signUp();
			const pending = me.jar.get("__Host-girae_pending")!;
			expect(await PlayerSessionsDB.resolve(pending)).toBeNull();
			await WebAccountsDB.approve(id, "staff", 1);
			await me.post(web.readStatus);
			const player = me.jar.get("__Host-girae_player")!;
			me.jar.set("__Host-girae_pending", player);
			expect(await me.post(web.readStatus)).toMatchObject({ state: "signed_out" });
			expect(await db.$count(webPendingSessions, eq(webPendingSessions.accountId, id))).toBe(0);
		});
	});

	test("the switch refuses new accounts, and whoever has one still gets in", async () => {
		const { email, id } = await signUp();
		await WebAccountsDB.approve(id, "staff", 1);
		const late = visitor(), lateEmail = newEmail();
		await late.post(web.requestCode, { email: lateEmail });
		expect(await late.post(web.checkCode, { code: codeFor(lateEmail) })).toMatchObject({ state: "new" });
		await SettingsDB.setWebSignUpsEnabled(false);
		try {
			expect(await late.post(web.signUp, { ...chosen(), name: "Bia" })).toMatchObject({ status: 404, state: "closed" });
			expect(await visitor().post(web.drawFirstCard)).toMatchObject({ status: 404, state: "closed" });
			expect((await signIn(newEmail())).got).toMatchObject({ state: "closed" });
			expect((await signIn(email)).got).toMatchObject({ state: "in" });
			expect(await account(lateEmail)).toBeUndefined();
		} finally {
			await SettingsDB.setWebSignUpsEnabled(true);
		}
	});

	describe("not set up", () => {
		test.each([
			["no mail service", () => { process.env.MAIL_API_KEY = ""; }], ["no secret", () => { env.BETTER_AUTH_SECRET = undefined; }],
			["a proxy it wasn't told about", () => { env.ADDRESS_HEADER = undefined; }],
		])("stays shut with %s", async (_, breakIt) => {
			const me = visitor();
			breakIt();
			for (const run of [web.drawFirstCard, web.requestCode]) expect(await me.post(run, { email: newEmail() })).toMatchObject({ status: 404, state: "closed" });
			expect(me.jar.size).toBe(0);
			expect(mails).toHaveLength(0);
		});
	});

	test("a database error says nothing to the browser or the log", async () => {
		const email = newEmail();
		const log = spyOn(console, "log").mockImplementation(() => {});
		const broken = spyOn(WebAccountsDB, "requestCode").mockImplementation(() => { throw Object.assign(new Error(`Failed query: select ${email}`), { cause: { code: "57014" } }); });
		try {
			expect(await visitor().post(web.requestCode, { email })).toMatchObject({ status: 500, state: "failed" });
			const said = log.mock.calls.flat().join("\n");
			expect(said).toContain("57014");
			expect(said).not.toContain(email);
		} finally {
			broken.mockRestore();
			log.mockRestore();
		}
	});

	describe("staff routes", () => {
		const staff = createCaller({ session: { id: "s" }, user: { email: "ana@girae.io" } } as any);

		test("need the staff's login, and a player's isn't one", async () => {
			const { me, id } = await signUp();
			await WebAccountsDB.approve(id, "staff", 1);
			await me.post(web.readStatus);
			for (const caller of [createCaller({} as any), createCaller({ sessionToken: me.jar.get("__Host-girae_player") } as any)]) {
				for (const call of [() => caller.webAccounts.list({ status: "pending" }), () => caller.webAccounts.approve({ id }), () => caller.webAccounts.reject({ id }), () => caller.webAccounts.related({ id }), () => caller.webAccounts.forget({ id }), () => caller.webAccounts.approveClear({ ids: [id] })])
					expect(await call().catch((e: any) => e.code)).toBe("UNAUTHORIZED");
			}
		});

		test("say who decided", async () => {
			const [yes, no] = [await signUp(), await signUp()];
			expect((await staff.webAccounts.approve({ id: yes.id })).ok).toBe(true);
			expect((await staff.webAccounts.reject({ id: no.id })).ok).toBe(true);
			expect((await account(yes.email)).decidedBy).toBe("ana@girae.io");
			expect((await account(no.email)).decidedBy).toBe("ana@girae.io");
		});

		test("approving the clear ones looks again at each", async () => {
			const clear = await signUp();
			const ip = visitor().ip;
			const [a, b] = [await signUp(visitor({ ip, zone: "same" })), await signUp(visitor({ ip, zone: "same" }))];
			expect(await staff.webAccounts.approveClear({ ids: [clear.id, a.id, b.id] })).toEqual({ approved: [clear.id] });
			expect((await account(a.email)).status).toBe("pending");
			const { rows } = await staff.webAccounts.list({ status: "pending", limit: 100 });
			expect(rows.find((r) => r.account.id === a.id)).toMatchObject({ risk: "repeated" });
		});

		test("nothing of what was hashed gets to the page", async () => {
			const { id, me } = await signUp();
			const text = JSON.stringify([await staff.webAccounts.list({ status: "pending", limit: 100 }), await staff.webAccounts.related({ id })]);
			expect(text).not.toMatch(/[0-9a-f]{64}/);
			expect(text).not.toContain(me.ip);
		});
	});
});
