import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { TestFixtures } from "@girae/tests";
import { eq } from "drizzle-orm";
import { CardsDB } from "../../cards";
import { db } from "../../index";
import { auditLogs } from "../../schemas/audit";
import { tradeListingItems, tradeListings, tradeOfferItems, tradeOffers } from "../../schemas/tradeMarket";
import { SettingsDB } from "../../settings";
import { UsersDB } from "../../users";

const later = () => new Date(Date.now() + 3_600_000);

describe("trade market rows when cards and players go away", () => {
  const fx = new TestFixtures();
  let owner: number, other: number, source: number, target: number;

  beforeEach(async () => {
    owner = (await fx.user({ displayName: "Test Market Owner" })).id;
    other = (await fx.user({ displayName: "Test Market Other" })).id;
    source = (await fx.card({ name: `Test Market Source ${Bun.randomUUIDv7()}` })).id;
    target = (await fx.card({ name: `Test Market Target ${Bun.randomUUIDv7()}` })).id;
  });

  afterEach(() => fx.cleanup());

  const listing = async (userId: number, items: Array<{ option: number; cardId: number }> = [], wantsWishlist = false) => {
    const [row] = await db.insert(tradeListings).values({ userId, wantsWishlist, expiresAt: later() }).returning();
    if (items.length) await db.insert(tradeListingItems).values(items.map(i => ({ ...i, listingId: row!.id, count: 1 })));
    return row!.id;
  };
  const offer = async (fromUserId: number, toUserId: number, cardId?: number, more: Partial<typeof tradeOffers.$inferInsert> = {}) => {
    const [row] = await db.insert(tradeOffers).values({ fromUserId, toUserId, expiresAt: later(), ...more }).returning();
    if (cardId) await db.insert(tradeOfferItems).values({ offerId: row!.id, side: 'from', cardId, count: 1 });
    return row!.id;
  };
  const listingStatus = async (id: number) => (await db.select().from(tradeListings).where(eq(tradeListings.id, id)))[0]?.status;
  const offerRow = async (id: number) => (await db.select().from(tradeOffers).where(eq(tradeOffers.id, id)))[0];
  const itemsOf = (id: number) => db.select().from(tradeListingItems).where(eq(tradeListingItems.listingId, id));

  for (const [name, remove] of [
    ['deleteCard', (id: number) => CardsDB.deleteCard(id)],
    ['deleteCardGuarded', (id: number) => CardsDB.deleteCardGuarded(id)],
    ['forceDeleteCard', (id: number) => CardsDB.forceDeleteCard(id)],
  ] as const) {
    test(`${name} closes what mentions the card, instead of leaving it asking for less`, async () => {
      const mentions = await listing(owner, [{ option: 1, cardId: source }, { option: 1, cardId: target }]);
      const unrelated = await listing(owner, [{ option: 1, cardId: target }]);
      const waiting = await offer(owner, other, source);
      const declined = await offer(owner, other, source, { status: 'declined' });

      await remove(source);

      expect(await CardsDB.getCard(source)).toBeFalsy();
      expect(await listingStatus(mentions)).toBe('cancelled');
      expect(await listingStatus(unrelated)).toBe('open');
      expect((await offerRow(waiting))?.status).toBe('cancelled');
      expect((await offerRow(declined))?.status).toBe('declined');
    });
  }

  test("merging cards moves the item, and closes a listing that had both", async () => {
    const one = await listing(owner, [{ option: 1, cardId: source }]);
    const both = await listing(owner, [{ option: 1, cardId: source }, { option: 1, cardId: target }]);
    const opposite = await listing(owner, [{ option: 0, cardId: source }, { option: 1, cardId: target }]);
    const waiting = await offer(owner, other, source);

    expect(await CardsDB.mergeCards(source, target)).toEqual({ ok: true });

    expect((await itemsOf(one)).map(i => i.cardId)).toEqual([target]);
    expect(await listingStatus(one)).toBe('open');
    expect(await listingStatus(both)).toBe('cancelled');
    expect(await listingStatus(opposite)).toBe('cancelled');
    expect((await db.select().from(tradeOfferItems).where(eq(tradeOfferItems.offerId, waiting))).map(i => i.cardId)).toEqual([target]);
    expect((await offerRow(waiting))?.status).toBe('waiting');
  });

  test("merging two players who trade with each other keeps the history and closes the rest", async () => {
    const third = (await fx.user({ displayName: "Test Market Third" })).id;
    fx.onCleanup(async () => { await db.delete(auditLogs).where(eq(auditLogs.actorUserId, owner)); });
    const mine = await listing(owner, [], true);
    const theirs = await listing(other, [], true);
    const between = await offer(owner, other);
    const waiting = await offer(other, third);
    const old = await offer(other, third, undefined, { status: 'accepted' });
    // the same listing matched with both accounts
    const thirdListing = await listing(third);
    const matched = await offer(third, owner, undefined, { listingId: thirdListing, kind: 'match' });
    await offer(third, other, undefined, { listingId: thirdListing, kind: 'match' });

    await UsersDB.mergeUsers(owner, other);

    expect(await listingStatus(mine)).toBe('open');
    expect(await listingStatus(theirs)).toBe('cancelled');
    expect(await offerRow(between)).toBeUndefined();
    expect(await offerRow(waiting)).toMatchObject({ fromUserId: owner, status: 'cancelled' });
    expect(await offerRow(old)).toMatchObject({ fromUserId: owner, status: 'accepted' });
    expect((await offerRow(matched))?.status).toBe('waiting');
  });
});

describe("the trade market setting", () => {
  let before: boolean;
  beforeAll(async () => { before = await SettingsDB.isTradeMarketEnabled(); });
  afterAll(async () => { await SettingsDB.setTradeMarketEnabled(before); });

  test("turns on and off", async () => {
    await SettingsDB.setTradeMarketEnabled(true);
    expect(await SettingsDB.isTradeMarketEnabled()).toBe(true);
    await SettingsDB.setTradeMarketEnabled(false);
    expect(await SettingsDB.isTradeMarketEnabled()).toBe(false);
  });
});
