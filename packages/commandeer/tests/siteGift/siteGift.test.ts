import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { bootstrapCommandeerWorkers, sentMessages, TestFixtures, waitFor } from "@girae/tests";
import { and, eq } from "drizzle-orm";
import { askCommandeer } from "@girae/common/queue/site";
import { db } from "@girae/database/index";
import { BlocksDB } from "@girae/database/blocks";
import { NotificationsDB } from "@girae/database/notifications";
import { MessagesDB } from "@girae/database/reports";
import { auditLogs } from "@girae/database/schemas/audit";
import { notifications } from "@girae/database/schemas/notifications";
import { userCards } from "@girae/database/schemas/cards";
import { giftMessages } from "@girae/database/schemas/reports";
import { users } from "@girae/database/schemas/users";
import { UsersDB } from "@girae/database/users";
import { giftFromSite, thankFromSite } from "../../services/donations/siteGift";

describe("gifts made on the site (real queue and worker)", () => {
  const fx = new TestFixtures();
  let me: number, duda: number, web: number, card: number, other: number;
  const dudaChat = "990000123401";

  beforeAll(async () => {
    await bootstrapCommandeerWorkers();
    me = (await fx.user({ displayName: "Test Gift _Me_", platform: "telegram", platformId: "990000123400" })).id;
    duda = (await fx.user({ displayName: "Test Gift Duda", platform: "telegram", platformId: dudaChat })).id;
    web = (await fx.user({ displayName: "Test Gift Web", platform: "web" })).id;
    card = (await fx.card({ name: "Test Gift Card" })).id;
    other = (await fx.card({ name: "Test Gift Other" })).id;
  });
  beforeEach(async () => {
    await db.delete(notifications).where(eq(notifications.userId, duda));
    await db.delete(giftMessages).where(eq(giftMessages.fromUserId, me));
    await db.update(users).set({ coins: 5000, mutedUntil: null, privacyMode: false, isBanned: false }).where(eq(users.id, me));
    await db.update(users).set({ coins: 0, receiveMessages: true, privacyMode: false, isBanned: false }).where(eq(users.id, duda));
    await db.delete(userCards).where(eq(userCards.userId, duda));
    await db.delete(userCards).where(eq(userCards.userId, me));
    await db.insert(userCards).values([{ userId: me, cardId: card, count: 3 }, { userId: me, cardId: other, count: 1 }]);
  });
  afterAll(() => fx.cleanup());

  const coins = async (id: number) => (await UsersDB.getUserById(id))!.coins;
  const has = async (userId: number, cardId: number) => (await db.select({ n: userCards.count }).from(userCards).where(and(eq(userCards.userId, userId), eq(userCards.cardId, cardId))))[0]?.n ?? 0;
  const give = (gift: { coins: number } | { cards: [number, number][] }, text?: string, toUserId = duda) => askCommandeer({ do: "gift", userId: me, toUserId, gift, text });
  const noticeOf = async (userId: number) => (await NotificationsDB.list(userId, 1))[0]!;
  const toDuda = (part: string) => sentMessages.filter(m => String(m.chatId) === dudaChat && m.text?.includes(part));

  test("coins with a message: moved once, in the notice, and in the chat", async () => {
    expect(await give({ coins: 2000 }, "gasta *tudo* na loja")).toBe("sent");
    expect([await coins(me), await coins(duda)]).toEqual([3000, 2000]);
    const { notice } = await noticeOf(duda);
    expect(notice).toMatchObject({ kind: "pix", by: me, coins: 2000 });
    expect(await MessagesDB.received(duda, [(notice as { messageId: number }).messageId])).toMatchObject([{ text: "gasta *tudo* na loja" }]);
    await waitFor(() => toDuda("2.000").length === 1, { label: "the message with the coins" });
    expect(toDuda("2.000")[0]!.text).toContain("*tudo*");
  });

  test("cards: all or none, and staff can still find it to undo it", async () => {
    expect(await give({ cards: [[card, 2], [other, 2]] })).toBe("lacking");
    expect([await has(me, card), await has(me, other), await has(duda, card)]).toEqual([3, 1, 0]);
    expect(await give({ cards: [[card, 2], [other, 1]] }, "para você")).toBe("sent");
    expect([await has(me, card), await has(me, other), await has(duda, card), await has(duda, other)]).toEqual([1, 0, 2, 1]);
    expect((await noticeOf(duda)).notice).toMatchObject({ kind: "donation", by: me, count: 3, cardId: card });
    await waitFor(() => toDuda("Test Gift Card").length === 1, { label: "the message with the cards" });
    expect(toDuda("Test Gift Card")[0]!.text).toContain("para você");
    expect(await db.select({ metadata: auditLogs.metadata }).from(auditLogs).where(and(eq(auditLogs.actorUserId, me), eq(auditLogs.action, "card.doar"))))
      .toEqual([{ metadata: { recipientUserId: duda, cards: [{ cardId: card, count: 2 }, { cardId: other, count: 1 }] } }]);
  });

  test("two at once can't give the same coins twice", async () => {
    const both = await Promise.all([give({ coins: 3000 }), give({ coins: 3000 })]);
    expect(both.sort()).toEqual(["lacking", "sent"]);
    expect([await coins(me), await coins(duda)]).toEqual([2000, 3000]);
  });

  test("nothing moves when it can't", async () => {
    expect(await give({ coins: 999 })).toBe("lacking");
    expect(await give({ coins: 6000 })).toBe("lacking");
    expect(await give({ coins: 1000 }, undefined, me)).toBe("unreachable");
    await UsersDB.setPrivacyMode(duda, true);
    expect(await give({ coins: 1000 })).toBe("unreachable");
    await UsersDB.setPrivacyMode(duda, false);
    await BlocksDB.block(duda, me);
    expect([await give({ coins: 1000 }), await give({ cards: [[card, 1]] })]).toEqual(["unreachable", "unreachable"]);
    await BlocksDB.unblock(duda, me);
    let threw: unknown;
    try { await giftFromSite({ do: "gift", userId: me, toUserId: duda, gift: { coins: 1000 } }, Date.now() - 60_000); } catch (e) { threw = e; }
    expect(threw).toBeInstanceOf(Error);
    expect([await coins(me), await has(me, card)]).toEqual([5000, 3]);
  });

  test("the gift goes without the message when messages are off or the sender is silenced", async () => {
    await UsersDB.setReceiveMessages(duda, false);
    expect(await give({ coins: 1000 }, "oi")).toBe("quiet");
    await UsersDB.setReceiveMessages(duda, true);
    await db.update(users).set({ mutedUntil: new Date(Date.now() + 60_000) }).where(eq(users.id, me));
    expect(await give({ coins: 1500 }, "segredo")).toBe("quiet");
    expect((await noticeOf(duda)).notice).not.toHaveProperty("messageId");
    await waitFor(() => toDuda("1.500").length === 1, { label: "the coins without the message" });
    expect(toDuda("segredo")).toEqual([]);
  });

  test("a player without a chat gets it on the site, and thanks once", async () => {
    expect(await give({ coins: 1000 }, "oi", web)).toBe("sent");
    const { id } = await noticeOf(web);
    expect(await askCommandeer({ do: "thank", userId: duda, noticeId: id })).toBe(false);
    const both = await Promise.all([askCommandeer({ do: "thank", userId: web, noticeId: id }), askCommandeer({ do: "thank", userId: web, noticeId: id })]);
    expect(both.sort()).toEqual([false, true]);
    await waitFor(async () => (await noticeOf(me))?.notice.kind === "thanks", { label: "the thanks" });
    expect((await noticeOf(me)).notice).toEqual({ kind: "thanks", by: web });
    expect(await thankFromSite({ do: "thank", userId: me, noticeId: (await noticeOf(me)).id }, Date.now())).toBe(false);
  });
});
