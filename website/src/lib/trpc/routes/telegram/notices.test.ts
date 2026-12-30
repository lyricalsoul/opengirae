import { afterAll, beforeAll, expect, mock, test } from "bun:test";
import { sign } from "@tma.js/init-data-node";
import { eq } from "drizzle-orm";
import { TestFixtures } from "../../../../../../packages/tests";
import { db } from "@girae/database/index";
import { NotificationsDB } from "@girae/database/notifications";
import { PrestigeDB } from "@girae/database/prestige";
import { ascensionAccounts, ascensions } from "@girae/database/schemas/prestige";
import { users } from "@girae/database/schemas/users";
import { SettingsDB } from "@girae/database/settings";
import { UsersDB } from "@girae/database/users";

const TOKEN = "test-token-not-a-real-secret";
mock.module("$env/dynamic/private", () => ({ env: { TELEGRAM_TOKEN: TOKEN } }));
const { telegramNoticesRouter } = await import("./notices");

const fx = new TestFixtures();
let prestige: boolean;
beforeAll(async () => {
	prestige = await SettingsDB.isPrestigeEnabled();
	await SettingsDB.setPrestigeEnabled(true);
});
afterAll(async () => {
	await SettingsDB.setPrestigeEnabled(prestige);
	await fx.cleanup();
});

async function player() {
	const telegramId = 910_000_000_000 + Math.floor(Math.random() * 1e9);
	const { id } = await fx.user({ displayName: "Test Notices App", platform: "telegram", platformId: String(telegramId) });
	fx.onCleanup(async () => {
		await db.delete(ascensions).where(eq(ascensions.userId, id));
		await db.delete(ascensionAccounts).where(eq(ascensionAccounts.userId, id));
	});
	const caller = telegramNoticesRouter.createCaller({ tmaInitData: sign({ user: { id: telegramId, first_name: "Test" } } as never, TOKEN, new Date()) } as never);
	return { id, caller };
}
const last = async (id: number) => (await NotificationsDB.list(id, 1))[0]!;

test("marks as read only the player's own, and only up to the one they saw", async () => {
	const [me, other] = [await player(), await player()];
	for (const p of [me, other]) await NotificationsDB.add(p.id, { kind: "drawsFull", count: 1 });
	const seen = await last(me.id);
	await NotificationsDB.add(me.id, { kind: "drawsFull", count: 2 });
	await me.caller.markRead({ id: seen.id });
	expect([await NotificationsDB.countUnread(me.id), await NotificationsDB.countUnread(other.id)]).toEqual([1, 1]);
});

test("clearing keeps what arrived later, what waits for an answer and everyone else's", async () => {
	const [me, other] = [await player(), await player()];
	const [asked] = await db.insert(ascensions).values({ userId: other.id, promised: 1, expiresAt: new Date(Date.now() + 60_000) }).returning();
	await db.insert(ascensionAccounts).values({ ascensionId: asked!.id, userId: me.id, asked: true });
	const ask = { kind: "connectAsk", by: other.id, workflowId: "x" } as const;
	const soon = Date.now() + 60_000;
	await NotificationsDB.add(other.id, { kind: "drawsFull", count: 1 });
	await NotificationsDB.add(me.id, { kind: "drawsFull", count: 1 });
	await NotificationsDB.add(me.id, { ...ask, until: 1 });
	await NotificationsDB.add(me.id, { ...ask, until: soon, closed: true });
	await NotificationsDB.add(me.id, { kind: "ascendAsk", by: other.id, ascensionId: 0 });
	const connect = await NotificationsDB.add(me.id, { ...ask, until: soon });
	const ascend = await NotificationsDB.add(me.id, { kind: "ascendAsk", by: other.id, ascensionId: asked!.id });
	const later = await NotificationsDB.add(me.id, { kind: "drawsFull", count: 2 });
	await me.caller.clear({ id: ascend });
	expect((await NotificationsDB.list(me.id, 20)).map((n) => n.id)).toEqual([later, ascend, connect]);
	expect(await NotificationsDB.countUnread(other.id)).toBe(1);
});

test("the switches change one at a time", async () => {
	const me = await player();
	const before = (await UsersDB.getUserById(me.id))!;
	await me.caller.setAlerts({ drawsFull: !before.notifyDrawsFull });
	expect(await UsersDB.getUserById(me.id)).toMatchObject({ notifyDrawsFull: !before.notifyDrawsFull, notifyWishInStore: before.notifyWishInStore });
});

test("an ascension is answered once, by the account that was asked", async () => {
	const ask = async () => {
		const [me, alt, stranger] = [await player(), await player(), await player()];
		await db.update(users).set({ coins: 150_000 }).where(eq(users.id, me.id));
		// one with nothing to lose isn't asked
		await db.update(users).set({ coins: 5 }).where(eq(users.id, alt.id));
		await UsersDB.connectAccounts(me.id, alt.id);
		const asked = await PrestigeDB.request(me.id, 1);
		if (!asked.ok) throw new Error(JSON.stringify(asked.preview.refusal));
		await NotificationsDB.add(alt.id, { kind: "ascendAsk", by: me.id, ascensionId: asked.ascension.id });
		return { me, alt, stranger, id: (await last(alt.id)).id };
	};
	const yes = await ask();
	expect(await yes.stranger.caller.answer({ id: yes.id, accept: true })).toBe("gone");
	expect(await yes.me.caller.answer({ id: yes.id, accept: true })).toBe("gone");
	const answers = await Promise.all([1, 2, 3].map(() => yes.alt.caller.answer({ id: yes.id, accept: true })));
	expect(answers.sort()).toEqual(["accepted", "gone", "gone"]);

	const no = await ask();
	await SettingsDB.setPrestigeEnabled(false);
	expect(await no.alt.caller.answer({ id: no.id, accept: true })).toBe("gone");
	await SettingsDB.setPrestigeEnabled(true);
	expect(await no.alt.caller.answer({ id: no.id, accept: false })).toBe("refused");
	expect(await no.alt.caller.answer({ id: no.id, accept: true })).toBe("gone");
	expect((await UsersDB.getUserById(no.me.id))!.coins).toBe(150_000);
});
