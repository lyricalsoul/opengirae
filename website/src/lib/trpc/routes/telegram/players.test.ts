import { afterAll, expect, mock, test } from "bun:test";
import { sign } from "@tma.js/init-data-node";
import { TestFixtures } from "../../../../../../packages/tests";
import { BlocksDB } from "@girae/database/blocks";
import { NotificationsDB } from "@girae/database/notifications";
import { MessagesDB, ReportsDB } from "@girae/database/reports";
import { UsersDB } from "@girae/database/users";
import { noticesPage } from "#lib/server/player/notices.ts";
import { blockedPage } from "#lib/server/player/profile.ts";

const TOKEN = "test-token-not-a-real-secret";
mock.module("#lib/server/env.ts", () => ({ env: { TELEGRAM_TOKEN: TOKEN } }));
const { telegramPlayersRouter } = await import("./players");
const { reportsRouter } = await import("../reports");
const { usersRouter } = await import("../users");

const fx = new TestFixtures();
afterAll(() => fx.cleanup());

async function player(displayName: string) {
	const telegramId = 920_000_000_000 + Math.floor(Math.random() * 1e9);
	const { id } = await fx.user({ displayName, platform: "telegram", platformId: String(telegramId) });
	return { id, caller: telegramPlayersRouter.createCaller({ tmaInitData: sign({ user: { id: telegramId, first_name: "Test" } } as never, TOKEN, new Date()) } as never) };
}
const user = async (id: number) => (await UsersDB.getUserById(id))!;
const staff = { session: { id: "test" }, user: { name: "Test Staff" } } as never;

test("a gift's message shows in the notice, and is reported from there", async () => {
	const [me, sender, stranger] = [await player("Test Players Me"), await player("Test Players Sender"), await player("Test Players Stranger")];
	const messageId = (await MessagesDB.save(sender.id, me.id, "manda seu login", { coins: 5 }))!;
	await NotificationsDB.add(me.id, { kind: "pix", by: sender.id, coins: 5, messageId });
	const row = async () => (await noticesPage(await user(me.id), new URL("https://girae.io/beta/notificacoes"), "pt")).rows[0]!;
	expect((await row()).message).toEqual({ id: messageId, text: "manda seu login", reported: false, by: "Test Players Sender" });

	const input = { id: messageId, reason: "scam", block: true } as const;
	expect(await stranger.caller.report(input)).toBe("gone");
	expect(await BlocksDB.count(stranger.id)).toBe(0);
	expect(await me.caller.report(input)).toBe("sent");
	expect((await row()).message!.reported).toBe(true);

	const list = async (q = "") => (await blockedPage({ user: await user(me.id) } as never, new URL(`https://girae.io/?q=${q}`))).rows.map((r) => r.name);
	expect([await list(), await list("sender"), await list("%")]).toEqual([["Test Players Sender"], ["Test Players Sender"], []]);
	await me.caller.unblock({ id: sender.id });
	expect(await list()).toEqual([]);

	const { newest } = (await ReportsDB.detail(sender.id))!;
	const admin = reportsRouter.createCaller(staff);
	await expect(admin.decide({ id: sender.id, upTo: newest, decision: { action: "ban", reason: "  " } })).rejects.toThrow();
	await expect(reportsRouter.createCaller({} as never).detail({ id: sender.id })).rejects.toThrow();
	expect(await admin.decide({ id: sender.id, upTo: newest, decision: { action: "ban", reason: "Golpe" } })).toBe(true);
	expect((await admin.detail({ id: sender.id }))!.history).toMatchObject([{ action: "ban", by: "Test Staff" }]);
	await expect(sender.caller.unblock({ id: me.id })).rejects.toThrow();
});

test("the staff can't ban without a reason", async () => {
	const { id } = await player("Test Players Ban");
	const users = usersRouter.createCaller(staff);
	await expect(users.setBanned({ userId: id, isBanned: true } as never)).rejects.toThrow();
	await users.setBanned({ userId: id, isBanned: true, banMessage: "Spam" });
	expect(await user(id)).toMatchObject({ isBanned: true, banMessage: "Spam" });
	await users.setBanned({ userId: id, isBanned: false });
	expect(await user(id)).toMatchObject({ isBanned: false, banMessage: null, bannedAt: null });
});
