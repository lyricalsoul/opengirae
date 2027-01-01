import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { eq, inArray, sql } from "drizzle-orm";
import { TestFixtures } from "@girae/tests";
import { db } from "../../index";
import { BlocksDB } from "../../blocks";
import { CardsDB } from "../../cards";
import { ChatDB, type ChatMessage } from "../../chat";
import { MAX_CHAT_CARDS, MAX_CHAT_TEXT, MESSAGES_BEFORE_ANSWER, NEW_PEOPLE_PER_DAY, type ChatRefusal } from "../../chatRules";
import { LiveDB } from "../../live";
import { hasLink } from "../../reportRules";
import { ReportsDB } from "../../reports";
import { categories, trades } from "../../schemas/cards";
import { chatMembers, chatMessages, chatRooms } from "../../schemas/chat";
import { reports } from "../../schemas/reports";
import { linkedAccounts, users } from "../../schemas/users";
import { SettingsDB } from "../../settings";
import { UsersDB } from "../../users";

describe("the chat", () => {
  const fx = new TestFixtures();
  beforeAll(async () => { await SettingsDB.setLiveEnabled(true); await SettingsDB.setChatEnabled(true); await SettingsDB.setChatRoomsEnabled(true); });
  afterAll(async () => {
    await SettingsDB.setLiveEnabled(false); await SettingsDB.setChatEnabled(false); await SettingsDB.setChatRoomsEnabled(false);
    await fx.cleanup();
  });

  const player = async (displayName = "Test Chat") => {
    const platformId = `test-chat-${Bun.randomUUIDv7()}`;
    const { id } = await fx.user({ displayName, platform: "telegram", platformId });
    const ticket = await LiveDB.createTicket({ platform: "telegram", platformId });
    const { rows: [row] } = await db.execute<{ key: string }>(sql`SELECT live.open(${ticket}) AS key`);
    return { id, key: row!.key, platformId };
  };
  type Player = Awaited<ReturnType<typeof player>>;
  const array = (ids: number[]) => sql`${`{${ids}}`}::int[]`;
  const say = async (p: Player, room: number, text: string, { offers = [], wants = [], ref = crypto.randomUUID() }: { offers?: number[]; wants?: number[]; ref?: string } = {}) => {
    const { rows: [row] } = await db.execute<{ said: (Partial<ChatMessage> & { refused?: ChatRefusal; again?: boolean }) | null }>(sql`SELECT live.say(${p.key}, ${room}, ${ref}::uuid, ${text}, ${array(offers)}, ${array(wants)}) AS said`);
    return row!.said;
  };
  const why = async (...args: Parameters<typeof say>) => (await say(...args))?.refused ?? "sent";
  const chats = async (p: Player) => (await db.execute<{ chats: number }>(sql`SELECT chats FROM live.see(ARRAY[${p.key}])`)).rows[0]!.chats;
  const list = async (p: Player, asking = false) => (await ChatDB.conversations(p.id, { asking, limit: 30, offset: 0 })).rows;
  const texts = async (p: Player, room: number) => (await ChatDB.messages(p.id, room, { limit: 50 }))?.messages.map(m => m.text) ?? null;
  const trade = (a: Player, b: Player) => db.insert(trades).values({ user1Id: a.id, user2Id: b.id, cardsUser1: [], cardsUser2: [] });
  const everyone = async () => (await ChatDB.rooms()).find(r => r.categoryId === null)!.id;

  test("the first messages are a request, and answering accepts it", async () => {
    const [ana, leo] = [await player("Test Chat Ana"), await player("Test Chat Leo")];
    const room = (await ChatDB.open(ana.id, leo.id))!;
    expect(await ChatDB.open(leo.id, ana.id)).toBe(room);
    expect([await list(ana), await list(leo), await list(leo, true)]).toEqual([[], [], []]);

    for (let i = 0; i < MESSAGES_BEFORE_ANSWER; i++) expect(await why(ana, room, `oi ${i}`)).toBe("sent");
    expect(await why(ana, room, "responde")).toBe("waiting");
    expect([await list(ana), await list(leo), await chats(leo), await chats(ana)]).toMatchObject([[{ id: room, mine: true, text: "oi 2" }], [], 3, 0]);
    expect([await ChatDB.countNew(leo.id), await ChatDB.isThere(leo.id, room, ana.id), await ChatDB.isThere((await player()).id, room, ana.id)]).toEqual([3, true, false]);
    expect(await list(leo, true)).toMatchObject([{ id: room, unread: 3, other: { id: ana.id, displayName: "Test Chat Ana" } }]);
    expect((await ChatDB.about(leo.id, room))!.asking).toBe(true);

    await db.execute(sql`SELECT live.read(${leo.key}, ${room})`);
    expect(await chats(leo)).toBe(0);
    expect(await why(leo, room, "oi!")).toBe("sent");
    expect(await why(ana, room, "agora foi")).toBe("sent");
    expect((await list(leo))[0]).toMatchObject({ id: room, unread: 1, text: "agora foi" });
    expect(await texts(ana, room)).toEqual(["oi 0", "oi 1", "oi 2", "oi!", "agora foi"]);
  });

  test("whoever is declined sees the same as before, and the other can change their mind", async () => {
    const [ana, leo] = [await player(), await player()];
    const room = (await ChatDB.open(ana.id, leo.id))!;
    await say(ana, room, "oi");
    expect(await ChatDB.answer(ana.id, room, true)).toBe(false);
    expect(await ChatDB.answer((await player()).id, room, true)).toBe(false);
    const before = [await list(ana), await ChatDB.about(ana.id, room)];
    expect(await ChatDB.answer(leo.id, room, false)).toBe(true);
    expect([await list(ana), await ChatDB.about(ana.id, room)]).toEqual(before);
    expect(await list(leo, true)).toEqual([]);
    expect([await why(ana, room, "e aí"), await why(ana, room, "?"), await why(ana, room, "??")]).toEqual(["sent", "sent", "waiting"]);
    expect(await chats(leo)).toBe(0);
    expect(await why(leo, (await ChatDB.open(leo.id, ana.id))!, "mudei de ideia")).toBe("sent");
    expect(await why(ana, room, "opa")).toBe("sent");
  });

  test("everyone, people they traded with, or nobody", async () => {
    const [ana, leo, bia] = [await player(), await player(), await player()];
    await trade(ana, leo);
    const can = async () => [!!(await ChatDB.open(ana.id, leo.id)), !!(await ChatDB.open(bia.id, leo.id))];
    await UsersDB.setChatFrom(leo.id, "traded");
    expect(await can()).toEqual([true, false]);
    await UsersDB.setChatFrom(leo.id, "nobody");
    expect(await can()).toEqual([false, false]);
    await UsersDB.setChatFrom(leo.id, "everyone");
    expect(await can()).toEqual([true, true]);
    // a hidden profile is never open to everyone
    await db.update(users).set({ privacyMode: true }).where(eq(users.id, leo.id));
    expect(await can()).toEqual([true, false]);

    // opened while they still could, and checked again when it's sent
    const room = (await ChatDB.open(ana.id, leo.id))!;
    await UsersDB.setChatFrom(leo.id, "nobody");
    expect(await why(ana, room, "oi")).toBe("closed");
    expect([await ChatDB.open(ana.id, ana.id), await ChatDB.open(ana.id, 2_000_000_000)]).toEqual([null, null]);
  });

  test("five new people a day, even all at once", async () => {
    const ana = await player();
    const rooms: number[] = [];
    for (let i = 0; i < NEW_PEOPLE_PER_DAY + 3; i++) rooms.push((await ChatDB.open(ana.id, (await player()).id))!);
    const results = await Promise.all(rooms.map(r => why(ana, r, "oi")));
    expect(results.toSorted()).toEqual([...Array(3).fill("limit"), ...Array(NEW_PEOPLE_PER_DAY).fill("sent")]);
    // the ones who got it aren't new anymore
    expect(await why(ana, rooms[results.indexOf("sent")]!, "tudo bem?")).toBe("sent");
    await db.update(chatRooms).set({ startedAt: sql`now() - interval '25 hours'` }).where(eq(chatRooms.startedById, ana.id));
    expect(await why(ana, rooms[results.indexOf("limit")]!, "oi")).toBe("sent");
  });

  test("two who open and write at once get one conversation", async () => {
    const [ana, leo] = [await player(), await player()];
    const opened = await Promise.all([ana, leo, ana, leo].map((p, i) => ChatDB.open(p.id, [leo, ana, leo, ana][i]!.id)));
    expect(new Set(opened).size).toBe(1);
    expect(await Promise.all([why(ana, opened[0]!, "oi"), why(leo, opened[0]!, "oi")])).toEqual(["sent", "sent"]);
    expect((await db.select().from(chatRooms).where(eq(chatRooms.id, opened[0]!)))[0]!.state).toBe("open");
  });

  test("a block hides both, and ends the conversation while it lasts", async () => {
    const [ana, leo, bia] = [await player(), await player(), await player()];
    const [room, hall] = [(await ChatDB.open(ana.id, leo.id))!, await everyone()];
    await say(ana, room, "oi");
    await say(ana, hall, `da ana ${ana.id}`);
    expect(await chats(leo)).toBe(1);
    await BlocksDB.block(leo.id, ana.id);
    expect([await chats(leo), await why(ana, room, "oi?"), await why(leo, room, "x"), await texts(ana, room), await ChatDB.open(ana.id, leo.id), await list(ana)]).toEqual([0, "closed", "closed", null, null, []]);
    expect(await texts(leo, hall)).not.toContain(`da ana ${ana.id}`);
    expect(await texts(bia, hall)).toContain(`da ana ${ana.id}`);
    const { rows: [entered] } = await db.execute<{ who: number; counted: boolean }>(sql`SELECT * FROM live.enter(${ana.key}, ${hall})`);
    expect(entered).toEqual({ who: ana.id, counted: true });
    expect(await say(ana, hall, "de novo")).toMatchObject({ without: [leo.id] });
    expect((await db.execute(sql`SELECT * FROM live.enter(${ana.key}, ${(await ChatDB.open(ana.id, bia.id))!})`)).rows).toEqual([{ who: ana.id, counted: false }]);
    await BlocksDB.unblock(leo.id, ana.id);
    expect(await texts(ana, room)).toEqual(["oi"]);
  });

  test("nobody else can read, write in, answer or report a private one", async () => {
    const [ana, leo, eva] = [await player(), await player(), await player()];
    const room = (await ChatDB.open(ana.id, leo.id))!;
    const { id } = (await say(ana, room, "segredo"))!;
    expect((await db.execute(sql`SELECT * FROM live.enter(${eva.key}, ${room})`)).rows).toEqual([]);
    expect([await texts(eva, room), await ChatDB.about(eva.id, room), await why(eva, room, "oi"), await ReportsDB.createAboutChat(eva.id, id!, "scam")]).toEqual([null, null, "closed", "gone"]);
    await db.execute(sql`SELECT live.read(${eva.key}, ${room})`);
    expect(await chats(leo)).toBe(1);
    expect(await say({ ...eva, key: "made up" }, room, "oi")).toBeNull();
  });

  test("silenced, banned, or with everything off, nothing is sent", async () => {
    const [ana, hall] = [await player(), await everyone()];
    await db.update(users).set({ mutedUntil: new Date(Date.now() + 60_000) }).where(eq(users.id, ana.id));
    expect(await why(ana, hall, "oi")).toBe("silenced");
    await db.update(users).set({ mutedUntil: null }).where(eq(users.id, ana.id));
    await SettingsDB.setChatRoomsEnabled(false);
    expect([await why(ana, hall, "oi"), await ChatDB.rooms()]).toEqual(["closed", []]);
    await SettingsDB.setChatRoomsEnabled(true);
    await SettingsDB.setChatEnabled(false);
    expect([await why(ana, hall, "oi"), await texts(ana, hall)]).toEqual(["closed", null]);
    await SettingsDB.setChatEnabled(true);
    await UsersDB.setBanned(ana.id, true);
    expect(await say(ana, hall, "oi")).toBeNull();
  });

  test("links and empty messages don't go, and what can't be seen is taken out", async () => {
    const [ana, hall] = [await player(), await everyone()];
    for (const text of ["entra em https://x.y", "www.golpe", "giros.com/gratis", "t.me/golpe", "discord.gg/abc", "GIROS.COM", "ganhe.vip", "gi\u200bros.com", "giros.c\u202eom", "giros.c\u200dom", "ｇｉｒｏｓ.com"]) expect([text, await why(ana, hall, text)]).toEqual([text, "link"]);
    for (const text of ["", "   ", "\u200b", "\u200d\ufe0f", "\u3164", "x".repeat(MAX_CHAT_TEXT + 1)]) expect([text, await why(ana, hall, text)]).toEqual([text, "text"]);
    expect((await say(ana, hall, "  oi\n\n tudo   bem?\u202e  "))!.text).toBe("oi tudo bem?");
    expect((await say(ana, hall, "👨‍👩‍👧 ❤️ não é maçã"))!.text).toBe("👨‍👩‍👧 ❤️ não é maçã");
    expect((await say(ana, hall, `a${"\u0301".repeat(50)}`))!.text!.length).toBeLessThan(6);
    expect(await why(ana, hall, "x".repeat(MAX_CHAT_TEXT))).toBe("sent");
    // the page says so earlier with the same rule
    const typed = ["oi.tudo bem?", "feliz ano novo!!", "custou 5.000", "tchau...ate mais", "kkkk.me manda", "comprei.agora", "https:", "a.com.br", "x.io", "meu.store_1", "é.com", "nota 10.top"];
    const { rows } = await db.execute<{ link: boolean }>(sql`SELECT public.chat_has_link(t) AS link FROM unnest(ARRAY[${sql.join(typed.map(t => sql`${t}`), sql`, `)}]) WITH ORDINALITY x(t, n) ORDER BY n`);
    expect(rows.map(r => r.link)).toEqual(typed.map(hasLink));
  });

  test("the same message sent twice is one", async () => {
    const [ana, leo, hall] = [await player(), await player(), await everyone()];
    const ref = crypto.randomUUID();
    const [a, b] = await Promise.all([say(ana, hall, "oi", { ref }), say(ana, hall, "oi", { ref })]);
    expect(a!.id).toBe(b!.id!);
    expect([a!.again, b!.again].filter(Boolean)).toHaveLength(1);
    // of someone else, it's just another message
    expect((await say(leo, hall, "oi", { ref }))!.id).not.toBe(a!.id!);
  });

  test("cards: only ones they have, that exist, that belong in the room, and not too many", async () => {
    const [ana, category, other] = [await player(), await fx.category(), await fx.category()];
    const sub = async (categoryId: number) => (await fx.subcategory({ categoryId, name: `Test Chat ${Bun.randomUUIDv7()}` })).id;
    const [here, there] = [await sub(category.id), await sub(other.id)];
    const cards: number[] = [];
    for (let i = 0; i < MAX_CHAT_CARDS + 1; i++) cards.push((await fx.card({ name: `Test Chat Card ${i}`, subcategoryId: here })).id);
    const elsewhere = (await fx.card({ name: "Test Chat Other", subcategoryId: there })).id;
    for (const c of [...cards.slice(1), elsewhere]) await fx.ownCard(ana.id, c, 1);
    const [room, hall] = [(await ChatDB.rooms()).find(r => r.categoryId === category.id)!.id, await everyone()];

    const sent = await say(ana, room, "", { offers: [cards[2]!, cards[1]!], wants: [cards[0]!] });
    expect(sent).toMatchObject({ text: "", offers: [{ id: cards[2]!, name: "Test Chat Card 2" }, { id: cards[1]! }], wants: [{ id: cards[0]! }] });
    expect((await ChatDB.messages(ana.id, room, { limit: 1 }))!.messages[0]! as object).toEqual({ ...sent, without: undefined });
    const refused = [{ offers: [cards[0]!] }, { wants: [2_000_000_000] }, { offers: [elsewhere] }, { wants: [elsewhere] }, { wants: cards }, { offers: [cards[1]!], wants: [cards[1]!] }, { wants: [cards[0]!, cards[0]!] }];
    for (const what of refused) expect([what, await why(ana, room, "oi", what)]).toEqual([what, "cards"]);
    expect(await why(ana, hall, "", { offers: [elsewhere, cards[1]!] })).toBe("sent");

    // one nobody knows about yet
    await db.update(categories).set({ eventVisibleFrom: new Date(Date.now() + 86_400_000) }).where(eq(categories.id, other.id));
    expect(await why(ana, hall, "oi", { wants: [elsewhere] })).toBe("cards");
  });

  test("an event's room is open while the event is, and the staff can close any", async () => {
    const [ana, { id: categoryId }] = [await player(), await fx.category()];
    const open = async () => (await ChatDB.rooms()).some(r => r.categoryId === categoryId);
    const dates = (from: number, to: number) => db.update(categories).set({ eventStartsAt: new Date(Date.now() + from * 60_000), eventEndsAt: new Date(Date.now() + to * 60_000) }).where(eq(categories.id, categoryId));
    expect(await open()).toBe(true);
    const [room] = await db.select().from(chatRooms).where(eq(chatRooms.categoryId, categoryId));
    await dates(5, 10);
    expect([await open(), await why(ana, room!.id, "oi")]).toEqual([false, "closed"]);
    await dates(-5, 10);
    expect([await open(), await why(ana, room!.id, "oi")]).toEqual([true, "sent"]);
    await dates(-10, -5);
    expect([await open(), await texts(ana, room!.id)]).toEqual([false, null]);
    await dates(-5, 10);
    await ChatDB.setClosed(room!.id, true);
    expect([await open(), await why(ana, room!.id, "oi")]).toEqual([false, "closed"]);
  });

  test("a report shows the staff only what was near it, and a ban empties the public rooms of them", async () => {
    const [ana, leo] = [await player("Test Chat Ana"), await player("Test Chat Leo")];
    const [room, hall] = [(await ChatDB.open(ana.id, leo.id))!, await everyone()];
    await say(ana, room, "primeira");
    await say(leo, room, "oi");
    for (let i = 0; i < 12; i++) await say(ana, room, `m${i}`);
    const bad = (await say(ana, room, "me passa sua senha"))!.id!;
    await say(ana, hall, `spam ${ana.id}`);
    expect([await ReportsDB.createAboutChat(leo.id, bad, "scam"), await ReportsDB.createAboutChat(leo.id, bad, "scam"), await ReportsDB.createAboutChat(ana.id, bad, "scam")]).toEqual([{ reportedId: ana.id, result: "sent" }, { reportedId: ana.id, result: "sent" }, "gone"]);
    expect(await db.$count(reports, eq(reports.reportedId, ana.id))).toBe(1);
    const { chats: [chat], newest } = (await ReportsDB.detail(ana.id))!;
    expect(chat).toMatchObject({ id: bad, isPrivate: true });
    expect(chat!.messages.map(m => m.text)).toEqual([...Array.from({ length: 10 }, (_, i) => `m${i + 2}`), "me passa sua senha"]);
    expect(chat!.messages.filter(m => m.reported).map(m => m.id)).toEqual([bad]);

    expect(await ChatDB.takeDown(bad)).toBe(true);
    expect(await texts(leo, room)).not.toContain("me passa sua senha");
    expect((await db.execute<{ message: number }>(sql`SELECT message FROM live.taken_down()`)).rows.map(r => r.message)).toContain(bad);
    await ReportsDB.decide(ana.id, { action: "ban", reason: "Golpe" }, newest, "Test");
    expect(await texts(leo, hall)).not.toContain(`spam ${ana.id}`);
  });

  test("at night, old messages go, except one in an open report", async () => {
    const [ana, leo] = [await player(), await player()];
    const [room, unused] = [(await ChatDB.open(ana.id, leo.id))!, (await ChatDB.open(ana.id, (await player()).id))!];
    const [old, reported, fresh] = [(await say(ana, room, "a"))!.id!, (await say(ana, room, "b"))!.id!, (await say(ana, room, "c"))!.id!];
    await ReportsDB.createAboutChat(leo.id, reported, "scam");
    await db.update(chatMessages).set({ createdAt: sql`now() - interval '91 days'` }).where(inArray(chatMessages.id, [old, reported]));
    await db.update(chatRooms).set({ createdAt: sql`now() - interval '2 days'` }).where(inArray(chatRooms.id, [room, unused]));
    await ChatDB.purge();
    expect((await db.select().from(chatMessages).where(eq(chatMessages.roomId, room))).map(m => m.id).sort()).toEqual([reported, fresh].sort());
    expect((await db.select().from(chatRooms).where(inArray(chatRooms.id, [room, unused]))).map(r => r.id)).toEqual([room]);
  });

  test("/link brings the conversations along, and /unlink gives them back", async () => {
    const [main, gone, leo] = [await player("Test Chat Main"), await player("Test Chat Gone"), await player("Test Chat Leo")];
    const [theirs, between] = [(await ChatDB.open(gone.id, leo.id))!, (await ChatDB.open(gone.id, main.id))!];
    await say(gone, theirs, "da outra conta");
    await say(gone, between, "oi, eu mesmo");
    expect(await UsersDB.mergeUsers(main.id, gone.id)).toBe("ok");
    expect((await list(main)).map(c => c.id)).toEqual([theirs]);
    expect((await ChatDB.messages(leo.id, theirs, { limit: 5 }))!.messages[0]!.by.id).toBe(main.id);
    expect([await texts(main, between), await why(main, between, "oi")]).toEqual([null, "closed"]);

    const undone = await UsersDB.undoLastMergeForUser(main.id, main.id);
    const [back] = await db.select({ id: linkedAccounts.userId }).from(linkedAccounts).where(eq(linkedAccounts.platformId, gone.platformId));
    expect(undone).toBeTruthy();
    fx.onCleanup(async () => {
      await db.execute(sql`DELETE FROM audit_logs WHERE "actorUserId" IN (${back!.id}, ${main.id})`);
      await db.execute(sql`DELETE FROM user_profiles WHERE "userId" = ${back!.id}`);
      await db.delete(linkedAccounts).where(eq(linkedAccounts.userId, back!.id));
      await db.delete(users).where(eq(users.id, back!.id));
    });
    expect(back!.id).not.toBe(main.id);
    expect(await list(main)).toEqual([]);
    expect((await ChatDB.conversations(back!.id, { asking: false, limit: 10, offset: 0 })).rows.map(c => c.id).sort()).toEqual([theirs, between].sort());
    expect(await db.$count(chatMembers, eq(chatMembers.roomId, between))).toBe(2);
  });

  test("what the page needs besides messages", async () => {
    const [ana, card] = [await player(), await fx.card({ name: "Test Chat Owned" })];
    await fx.ownCard(ana.id, card.id, 2);
    expect(await CardsDB.getOwnedCardQuantities(ana.id, [card.id, 1_999_999_999])).toEqual([{ cardId: card.id, count: 2 }]);
  });
});
