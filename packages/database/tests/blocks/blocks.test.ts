import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { TestFixtures } from "@girae/tests";
import { eq, inArray } from "drizzle-orm";
import { db } from "../../index";
import { BlocksDB } from "../../blocks";
import { auditLogs } from "../../schemas/audit";
import { userCards } from "../../schemas/cards";
import { tradeOffers } from "../../schemas/tradeMarket";
import { users } from "../../schemas/users";
import { TradeBrowseDB } from "../../tradeBrowse";
import { TradeMarketDB } from "../../tradeMarket";
import { UsersDB } from "../../users";

const c = (cardId: number) => ({ cardId, entryId: null, count: 1 });

describe("blocking", () => {
  let fx: TestFixtures;
  let ana: number, bia: number, anas: number, bias: number;

  beforeEach(async () => {
    fx = new TestFixtures();
    [ana, bia] = [(await fx.user({ displayName: "Test Block Ana" })).id, (await fx.user({ displayName: "Test Block Bia" })).id];
    await db.update(users).set({ coins: 5000 }).where(inArray(users.id, [ana, bia]));
    [anas, bias] = [(await fx.card({ name: `Test Block ${Bun.randomUUIDv7()}` })).id, (await fx.card({ name: `Test Block ${Bun.randomUUIDv7()}` })).id];
    await db.insert(userCards).values([{ userId: ana, cardId: anas, count: 1, tradable: true }, { userId: bia, cardId: bias, count: 1, tradable: true }]);
    fx.onCleanup(async () => {
      await db.delete(userCards).where(inArray(userCards.userId, [ana, bia]));
      await db.delete(auditLogs).where(eq(auditLogs.actorUserId, ana));
    });
  });
  afterEach(() => fx.cleanup());

  const offer = (from: number, toUserId: number) => TradeMarketDB.sendOffer(from, { toUserId, given: [c(from === ana ? anas : bias)], picked: [c(from === ana ? bias : anas)] });
  const reaches = async (from: number, to: number) => ({
    coins: await UsersDB.transferCoins(from, to, 1000), rep: await UsersDB.giveReputation(from, to), offer: (await offer(from, to)).ok, trade: await TradeBrowseDB.canTrade(from, to),
  });

  test("stops both of them from sending the other anything, and unblocking brings it back", async () => {
    expect(await BlocksDB.block(ana, bia)).toBe(true);
    const nothing = { coins: false, rep: false, offer: false, trade: false };
    expect([await reaches(ana, bia), await reaches(bia, ana)]).toEqual([nothing, nothing]);
    expect((await UsersDB.getUserById(bia))!.hasGivenRepToday).toBe(false);

    // only the one who blocked can take it back
    expect(await BlocksDB.unblock(bia, ana)).toBe(false);
    expect(await BlocksDB.unblock(ana, bia)).toBe(true);
    expect(await reaches(bia, ana)).toEqual({ coins: true, rep: true, offer: true, trade: true });
  });

  test("cancels what was waiting, from either side", async () => {
    const sent = [await offer(ana, bia), await offer(bia, ana)].map(r => (r.ok ? r.offerId : 0));
    await BlocksDB.block(ana, bia);
    const rows = await db.select({ status: tradeOffers.status }).from(tradeOffers).where(inArray(tradeOffers.id, sent));
    expect(rows).toEqual([{ status: 'cancelled' }, { status: 'cancelled' }]);
  });

  test("an offer sent at the same moment never stays waiting", async () => {
    await Promise.all([BlocksDB.block(ana, bia), offer(bia, ana), offer(ana, bia)]);
    const left = await db.select().from(tradeOffers).where(inArray(tradeOffers.fromUserId, [ana, bia]));
    expect(left.filter(o => o.status === 'waiting')).toEqual([]);
  });

  test("lists only whom you blocked, and refuses yourself, a repeat and nobody", async () => {
    await BlocksDB.block(ana, bia);
    expect([await BlocksDB.block(ana, bia), await BlocksDB.block(ana, ana), await BlocksDB.block(ana, 2_000_000_000)]).toEqual([false, false, false]);
    expect(await BlocksDB.list(ana, { limit: 10, offset: 0 })).toMatchObject({ total: 1, rows: [{ id: bia, name: "Test Block Bia" }] });
    expect(await BlocksDB.list(bia, { limit: 10, offset: 0 })).toEqual({ total: 0, rows: [] });
  });

  test("follows an account into the one it is merged with", async () => {
    const [other, cid] = [(await fx.user({ displayName: "Test Block Other", platform: 'discord' })).id, (await fx.user({ displayName: "Test Block Cid" })).id];
    await BlocksDB.block(other, bia);
    await BlocksDB.block(cid, other);
    await BlocksDB.block(ana, other);
    expect(await UsersDB.mergeUsers(ana, other)).toBe('ok');
    expect([await BlocksDB.areBlocked(ana, bia), await BlocksDB.areBlocked(cid, ana)]).toEqual([true, true]);
    expect((await BlocksDB.list(ana, { limit: 10, offset: 0 })).rows.map(r => r.id)).toEqual([bia]);
  });
});
