import { afterAll, beforeAll, expect, mock, test } from "bun:test";
import { eq } from "drizzle-orm";
import { TestFixtures } from "../../../../../packages/tests";
import { db } from "@girae/database/index";
import { PlayerSessionsDB } from "@girae/database/playerSessions";
import { PrestigeDB } from "@girae/database/prestige";
import { ascensionAccounts, ascensions } from "@girae/database/schemas/prestige";
import { users } from "@girae/database/schemas/users";
import { SettingsDB } from "@girae/database/settings";
import { UsersDB } from "@girae/database/users";

mock.module("$env/dynamic/private", () => ({ env: { TELEGRAM_TOKEN: "test-token-not-a-real-secret" } }));
const { createCaller } = await import("../../trpc/router");
const { ascensionOf } = await import("./prestige");

const fx = new TestFixtures();
let enabled: boolean;
beforeAll(async () => {
	enabled = await SettingsDB.isPrestigeEnabled();
	await SettingsDB.setPrestigeEnabled(true);
});
afterAll(async () => {
	await SettingsDB.setPrestigeEnabled(enabled);
	await fx.cleanup();
});

async function player(displayName: string, coins: number) {
	const platformId = String(940_000_000_000 + Math.floor(Math.random() * 1e9));
	const { id } = await fx.user({ displayName, platform: "telegram", platformId });
	await db.update(users).set({ coins }).where(eq(users.id, id));
	fx.onCleanup(async () => {
		await db.delete(ascensions).where(eq(ascensions.userId, id));
		await db.delete(ascensionAccounts).where(eq(ascensionAccounts.userId, id));
	});
	return {
		id,
		step: async () => ascensionOf((await UsersDB.getUserById(id))!),
		api: createCaller({ sessionToken: await PlayerSessionsDB.create("telegram", platformId) } as any).telegram.prestige,
	};
}

async function trio() {
	const [me, alt, empty] = [await player("Test ana", 150_000), await player("Test bia", 12_300), await player("Test vazia", 0)];
	await UsersDB.connectAccounts(me.id, alt.id);
	await UsersDB.connectAccounts(me.id, empty.id);
	return { me, alt, empty };
}
const ask = async (id: number) => {
	const asked = await PrestigeDB.request(id, 2);
	if (!asked.ok) throw new Error(JSON.stringify(asked.preview.refusal));
	return asked.ascension.id;
};

test("the review says what goes and who has to accept", async () => {
	const { me, alt, empty } = await trio();
	const step = await me.step();
	expect(step).toMatchObject({
		state: "can", prestige: 2, points: 162_300, missing: 152_700, ended: undefined,
		losses: [{ kind: "coins", count: 162_300, points: 162_300 }],
		accounts: [{ id: me.id, is: "you" }, { id: alt.id, is: "asked", points: 12_300 }, { id: empty.id, is: "empty" }],
	});
	expect(await empty.step()).toMatchObject({ state: "can", prestige: 2 });
	expect(await (await player("Test pouco", 8_750)).step()).toMatchObject({ state: "no", reason: "poor", missing: 26_250, part: 0.25 });
});

test("waiting shows each answer, only to who asked, and only they can cancel", async () => {
	const { me, alt, empty } = await trio();
	const id = await ask(me.id);
	expect(await me.step()).toMatchObject({ state: "waiting", id, promised: 2, members: [{ is: "you" }, { is: "waiting" }, { is: "empty" }] });
	expect(await alt.step()).toMatchObject({ state: "no", reason: "busy", other: undefined });
	expect(await empty.step()).toMatchObject({ state: "no", reason: "busy", other: undefined });
	expect(await alt.api.cancelAscension({ id })).toBe(false);
	expect(await me.api.cancelAscension({ id })).toBe(true);
	expect(await me.api.cancelAscension({ id })).toBe(false);
	expect(await me.step()).toMatchObject({ state: "can", ended: undefined });
});

test("a refusal and no answer in time are said, for a while", async () => {
	const { me, alt } = await trio();
	const id = await ask(me.id);
	await PrestigeDB.refuse(alt.id, id);
	expect(await me.step()).toMatchObject({ state: "can", ended: { status: "refused", name: "Test bia" } });
	const second = await ask(me.id);
	const end = (ago: number) => db.update(ascensions).set({ expiresAt: new Date(Date.now() - ago) }).where(eq(ascensions.id, second));
	await end(1_000);
	expect(await me.step()).toMatchObject({ state: "can", ended: { status: "expired", name: "Test bia" } });
	await end(3 * 86_400_000);
	expect(await me.step()).toMatchObject({ state: "can", ended: undefined });
});

test("done says what was received, and who only went along is told to wait", async () => {
	const { me, alt } = await trio();
	await PrestigeDB.accept(alt.id, await ask(me.id));
	const step = await me.step();
	expect(step).toMatchObject({ state: "done", received: 2, accounts: 2 });
	expect(step.state === "done" && step.again).toBeGreaterThan(Date.now() + 29 * 86_400_000);
	expect(await alt.step()).toMatchObject({ state: "no", reason: "recent", other: undefined });
	// long after, it can be done again
	await db.update(users).set({ coins: 40_000, ascendedAt: new Date(Date.now() - 31 * 86_400_000) }).where(eq(users.id, me.id));
	await db.update(users).set({ ascendedAt: null }).where(eq(users.id, alt.id));
	expect(await me.step()).toMatchObject({ state: "can", prestige: 1 });
});

test("nothing starts while it is off", async () => {
	const me = await player("Test fechado", 150_000);
	await SettingsDB.setPrestigeEnabled(false);
	try {
		expect(await me.api.ascend({ promised: 2 }).catch((e: any) => e.code)).toBe("FORBIDDEN");
	} finally {
		await SettingsDB.setPrestigeEnabled(true);
	}
	expect((await UsersDB.getUserById(me.id))!.coins).toBe(150_000);
});
