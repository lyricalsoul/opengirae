import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { eq, sql } from "drizzle-orm";
import { TestFixtures } from "@girae/tests";
import { db } from "../../index";
import { AuctionsDB } from "../../auctions";
import { CardsDB } from "../../cards";
import { MAX_UNREAD, NotificationsDB } from "../../notifications";
import { auctionBids, auctions, userCards } from "../../schemas/cards";
import { auditLogs } from "../../schemas/audit";
import { notifications } from "../../schemas/notifications";
import { linkedAccounts, userProfiles, users } from "../../schemas/users";
import { UsersDB } from "../../users";

describe("NotificationsDB", () => {
  let fx: TestFixtures;
  let me: number, other: number;
  beforeEach(async () => {
    fx = new TestFixtures();
    me = (await fx.user({ displayName: "Test Notices Me" })).id;
    other = (await fx.user({ displayName: "Test Notices Other", platform: "discord" })).id;
  });
  afterEach(() => fx.cleanup());

  test("lists newest first in parts, and one player never reaches another's", async () => {
    const ids: number[] = [];
    for (let i = 1; i <= 5; i++) ids.push(await NotificationsDB.add(me, { kind: "givenCoins", count: i }));
    const first = await NotificationsDB.list(me, 3);
    expect(first.map(n => n.notice)).toEqual([5, 4, 3].map(count => ({ kind: "givenCoins", count })));
    expect((await NotificationsDB.list(me, 3, first[2]!.id)).map(n => n.id)).toEqual([ids[1]!, ids[0]!]);
    expect(await NotificationsDB.list(other, 10)).toEqual([]);
    expect(await NotificationsDB.get(other, ids[0]!)).toBeUndefined();
    await NotificationsDB.markRead(other, ids[4]!);
    expect(await NotificationsDB.countUnread(me)).toBe(5);
  });

  test("reading leaves the ones that arrived after what was seen", async () => {
    const seen = await NotificationsDB.add(me, { kind: "cardsHeld" });
    await NotificationsDB.add(me, { kind: "cardsReturned" });
    await NotificationsDB.markRead(me, seen);
    expect((await NotificationsDB.list(me, 5)).map(n => n.readAt !== null)).toEqual([false, true]);
    expect(await NotificationsDB.countUnread(me)).toBe(1);
  });

  test("counts up to a limit", async () => {
    await db.insert(notifications).values(Array.from({ length: MAX_UNREAD + 5 }, () => ({ userId: me, kind: "cardsHeld", data: {} })));
    expect(await NotificationsDB.countUnread(me)).toBe(MAX_UNREAD);
  });

  test("only what is over 90 days old goes away", async () => {
    const [old, recent] = [await NotificationsDB.add(me, { kind: "cardsHeld" }), await NotificationsDB.add(me, { kind: "cardsHeld" })];
    await db.update(notifications).set({ createdAt: sql`now() - interval '91 days'` }).where(eq(notifications.id, old));
    await db.update(notifications).set({ createdAt: sql`now() - interval '89 days'` }).where(eq(notifications.id, recent));
    await NotificationsDB.purge();
    expect((await NotificationsDB.list(me, 5)).map(n => n.id)).toEqual([recent]);
  });

  test("/link brings them along, and /unlink gives each account its own back", async () => {
    const [mine, theirs] = [await NotificationsDB.add(me, { kind: "givenCoins", count: 1 }), await NotificationsDB.add(other, { kind: "givenCoins", count: 2 })];
    fx.onCleanup(async () => { await db.delete(auditLogs).where(eq(auditLogs.actorUserId, me)); });
    expect(await UsersDB.mergeUsers(me, other)).toBe("ok");
    expect((await NotificationsDB.list(me, 5)).map(n => n.id)).toEqual([theirs, mine]);
    const undone = await UsersDB.undoLastMergeForUser(me, me);
    if (!undone.ok) throw new Error(undone.reason);
    fx.onCleanup(async () => { for (const table of [linkedAccounts, userProfiles]) await db.delete(table).where(eq(table.userId, undone.newSecondaryUserId)); await db.delete(users).where(eq(users.id, undone.newSecondaryUserId)); });
    expect((await NotificationsDB.list(me, 5)).map(n => n.id)).toEqual([mine]);
    expect((await NotificationsDB.list(undone.newSecondaryUserId, 5)).map(n => n.id)).toEqual([theirs]);
  });

  test("being outbid is saved with the bid, only for whoever lost the lead", async () => {
    const seller = (await fx.user({ displayName: "Test Notices Seller" })).id;
    const rarityId = (await fx.rarity({ name: `Test Notices ${Bun.randomUUIDv7()}`, auctionBaseValue: 10_000 })).id;
    const subcategoryId = (await fx.subcategory({ categoryId: (await fx.category()).id, name: `Test Notices ${Bun.randomUUIDv7()}` })).id;
    const cardId = (await fx.card({ name: `Test Notices ${Bun.randomUUIDv7()}`, rarityId, subcategoryId })).id;
    await fx.ownCard(seller, cardId, 1);
    await CardsDB.setCardTradable(seller, cardId, true);
    await db.update(users).set({ coins: 10_000_000 }).where(sql`${users.id} IN (${me}, ${other})`);
    const made = await AuctionsDB.createAuction(seller, cardId);
    if (!made.ok) throw new Error(made.reason);
    const { id: auctionId, startingBid, bidIncrement } = made.auction;
    fx.onCleanup(async () => {
      await db.delete(auctionBids).where(eq(auctionBids.auctionId, auctionId));
      await db.delete(auctions).where(eq(auctions.id, auctionId));
      await db.delete(userCards).where(eq(userCards.cardId, cardId));
    });

    const second = startingBid + bidIncrement * 10;
    expect((await AuctionsDB.placeBid(auctionId, me, startingBid)).ok).toBe(true);
    expect((await AuctionsDB.placeBid(auctionId, other, startingBid)).ok).toBe(false);
    expect(await NotificationsDB.countUnread(me)).toBe(0);
    expect((await AuctionsDB.placeBid(auctionId, other, second)).ok).toBe(true);
    // raising their own bid outbids nobody
    expect((await AuctionsDB.placeBid(auctionId, other, second + bidIncrement * 10, { allowSelfRebid: true })).ok).toBe(true);
    expect((await NotificationsDB.list(me, 5)).map(n => n.notice)).toEqual([{ kind: "outbid", auctionId, cardId, amount: startingBid, current: second }]);
    expect(await NotificationsDB.countUnread(other)).toBe(0);
  });
});
