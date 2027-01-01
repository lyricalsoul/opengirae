import { afterAll, beforeAll, expect, mock, test } from "bun:test";
import { sign } from "@tma.js/init-data-node";
import { sql } from "drizzle-orm";
import { TestFixtures } from "../../../../../../packages/tests";
import { ChatDB } from '@girae/database/chat';
import { BlocksDB } from "@girae/database/blocks";
import { db } from "@girae/database/index";
import { LiveDB } from "@girae/database/live";
import { SettingsDB } from "@girae/database/settings";

const TOKEN = "test-token-not-a-real-secret";
mock.module("#lib/server/env.ts", () => ({ env: { TELEGRAM_TOKEN: TOKEN } }));
const { telegramChatRouter } = await import("./chat");
const { chatRouter } = await import("../chat");

const fx = new TestFixtures();
const turn = async (on: boolean) => { await SettingsDB.setLiveEnabled(on); await SettingsDB.setChatEnabled(on); await SettingsDB.setChatRoomsEnabled(on); };
beforeAll(() => turn(true));
afterAll(async () => { await turn(false); await fx.cleanup(); });

async function player(displayName: string) {
	const telegramId = 930_000_000_000 + Math.floor(Math.random() * 1e9);
	const platformId = String(telegramId);
	const { id } = await fx.user({ displayName, platform: "telegram", platformId });
	const ticket = await LiveDB.createTicket({ platform: "telegram", platformId });
	const { rows: [row] } = await db.execute<{ key: string }>(sql`SELECT live.open(${ticket}) AS key`);
	const say = async (room: number, text: string, offers: number[] = [], wants: number[] = []) => (await db.execute<{ said: { id: number; refused?: string } }>(sql`SELECT live.say(${row!.key}, ${room}, ${crypto.randomUUID()}::uuid, ${text}, ${`{${offers}}`}::int[], ${`{${wants}}`}::int[]) AS said`)).rows[0]!.said;
	return { id, say, caller: telegramChatRouter.createCaller({ tmaInitData: sign({ user: { id: telegramId, first_name: "Test" } } as never, TOKEN, new Date()) } as never) };
}

test("a conversation from the site: open, accept, read, report", async () => {
	const [ana, leo, eva] = [await player("Test Chat Route Ana"), await player("Test Chat Route Leo"), await player("Test Chat Route Eva")];
	const { id: categoryId } = await fx.category();
	const { id: subcategoryId } = await fx.subcategory({ categoryId, name: `Test Chat Route ${Bun.randomUUIDv7()}` });
	const card = await fx.card({ name: "Test Chat Route Card", subcategoryId });
	await fx.ownCard(ana.id, card.id, 1);
	await fx.ownCard(leo.id, card.id, 2);

	const room = (await ana.caller.open({ id: leo.id }))!;
	const { id } = await ana.say(room, "quer trocar?", [], [card.id]);
	expect((await leo.caller.conversations({ asking: true })).rows).toMatchObject([{ id: room, other: { id: ana.id } }]);
	expect(await leo.caller.messages({ room })).toMatchObject({ more: false, messages: [{ id, wants: [{ id: card.id }] }], about: { asking: true, other: { id: ana.id } }, mine: [{ cardId: card.id, count: 2 }] });
	expect([await eva.caller.messages({ room }), await eva.caller.answer({ room, accept: true }), await eva.caller.report({ id, reason: "scam", block: true })]).toEqual([null, false, "gone"]);
	expect(await eva.caller.block({ room, id: ana.id })).toBe(false);
	expect(await BlocksDB.count(eva.id)).toBe(0);

	expect(await leo.caller.answer({ room, accept: true })).toBe(true);
	expect(await leo.caller.report({ id, reason: "scam", block: true })).toBe("sent");
	expect([await BlocksDB.count(leo.id), await leo.caller.messages({ room }), await ana.caller.open({ id: leo.id })]).toEqual([1, null, null]);

	await eva.caller.setFrom({ from: "nobody" });
	expect(await ana.caller.open({ id: eva.id })).toBeNull();
	await expect(eva.caller.setFrom({ from: "friends" as never })).rejects.toThrow();
	await expect(telegramChatRouter.createCaller({} as never).conversations({ asking: false })).rejects.toThrow();
});

test("the staff closes a room and takes a message down, and nobody else can", async () => {
	const ana = await player("Test Chat Route Staff");
	const { id: categoryId } = await fx.category();
	const room = (await ChatDB.rooms()).find((r) => r.categoryId === categoryId)!.id;
	const { id } = await ana.say(room, "oi");
	const staff = chatRouter.createCaller({ session: { id: "test" }, user: { name: "Test Staff" } } as never);
	expect((await staff.rooms()).find((r) => r.id === room)).toMatchObject({ isClosed: false, today: 1 });
	expect(await staff.takeDown({ id })).toBe(true);
	expect((await ana.caller.messages({ room }))!.messages).toEqual([]);
	await staff.setClosed({ id: room, isClosed: true });
	expect([await ana.say(room, "oi"), await ana.caller.messages({ room })]).toEqual([{ refused: "closed" } as never, null]);
	for (const stranger of [chatRouter.createCaller({} as never)]) for (const run of [() => stranger.rooms(), () => stranger.takeDown({ id }), () => stranger.setClosed({ id: room, isClosed: false })]) await expect(run()).rejects.toThrow();
});
