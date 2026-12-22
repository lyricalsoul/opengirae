import { test, expect, describe, beforeEach, afterAll } from "bun:test";
import { TestFixtures } from "@girae/tests";
import { eq, inArray } from "drizzle-orm";
import { db } from "../../index";
import { CardsDB } from "../../cards";
import { users } from "../../schemas/users";
import { cards, wishlist, auctions, auctionBids, auctionWatches, auctionWatchNotifications, hipotecaSessions, hipotecaHoldings, cardCustomizationSubmissions } from "../../schemas/cards";
import { storefront, storefrontPurchases } from "../../schemas/storefront";

describe("removing a card other tables point at", () => {
  const fx = new TestFixtures();
  let seller: number, bidder: number, source: number, target: number;
  const madeCards: number[] = [], madeAuctions: number[] = [], madeStorefronts: number[] = [];

  afterAll(async () => {
    await db.delete(auctionWatchNotifications).where(inArray(auctionWatchNotifications.auctionId, madeAuctions));
    await db.delete(auctionBids).where(inArray(auctionBids.auctionId, madeAuctions));
    await db.delete(auctions).where(inArray(auctions.id, madeAuctions));
    await db.delete(auctionWatches).where(inArray(auctionWatches.cardId, madeCards));
    await db.delete(storefrontPurchases).where(inArray(storefrontPurchases.cardId, madeCards));
    await db.delete(storefront).where(inArray(storefront.id, madeStorefronts));
    await db.delete(wishlist).where(inArray(wishlist.cardId, madeCards));
    await fx.cleanup();
  });

  beforeEach(async () => {
    seller = (await fx.user({ displayName: "Test Delete Seller" })).id;
    bidder = (await fx.user({ displayName: "Test Delete Bidder" })).id;
    source = (await fx.card({ name: `Test Delete Source ${Bun.randomUUIDv7()}` })).id;
    target = (await fx.card({ name: `Test Delete Target ${Bun.randomUUIDv7()}` })).id;
    madeCards.push(source, target);
  });

  const auctionFor = async (cardId: number, status: 'active' | 'sold', bid?: number) => {
    const [row] = await db.insert(auctions).values({
      sellerId: seller, cardId, tradable: false, status, startingBid: 100, capPrice: 1000, bidIncrement: 10, overtimeIncrement: 10,
      currentBid: bid, currentBidderId: bid ? bidder : null, expiresAt: new Date(Date.now() + 3_600_000),
    }).returning();
    madeAuctions.push(row!.id);
    if (bid) await db.insert(auctionBids).values({ auctionId: row!.id, bidderId: bidder, amount: bid } as any);
    await db.insert(auctionWatchNotifications).values({ auctionId: row!.id, userId: bidder });
    return row!.id;
  };
  const shopRows = async (cardId: number) => {
    const [front] = await db.insert(storefront).values({ cardIds: [cardId] }).returning();
    madeStorefronts.push(front!.id);
    await db.insert(storefrontPurchases).values({ userId: bidder, cardId, storefrontId: front!.id });
    await db.insert(auctionWatches).values({ userId: bidder, cardId });
    return front!.id;
  };
  const exists = async (id: number) => (await db.select().from(cards).where(eq(cards.id, id))).length === 1;

  test("merging moves auctions, watches and shop rows to the target", async () => {
    const auctionId = await auctionFor(source, 'active', 200);
    const frontId = await shopRows(source);
    await db.insert(auctionWatches).values({ userId: bidder, cardId: target });

    expect(await CardsDB.mergeCards(source, target)).toEqual({ ok: true });

    expect(await exists(source)).toBe(false);
    expect((await db.select().from(auctions).where(eq(auctions.id, auctionId)))[0]!.cardId).toBe(target);
    expect((await db.select().from(storefront).where(eq(storefront.id, frontId)))[0]!.cardIds).toEqual([target]);
    expect((await db.select().from(auctionWatches).where(eq(auctionWatches.userId, bidder))).map(w => w.cardId)).toEqual([target]);
  });

  test("merging is refused while one seller has both cards up for auction", async () => {
    await auctionFor(source, 'active');
    await auctionFor(target, 'active');
    expect(await CardsDB.mergeCards(source, target)).toEqual({ ok: false, reason: 'auction_conflict' });
    expect(await exists(source)).toBe(true);
  });

  test("the guarded delete ignores wishes and watches, which hold nothing of value", async () => {
    await shopRows(source);
    await db.insert(wishlist).values({ userId: bidder, cardId: source, position: 0 });
    expect(await CardsDB.deleteCardGuarded(source)).toEqual({ ok: true });
    expect(await exists(source)).toBe(false);
  });

  test("the guarded delete refuses a card held in an auction instead of throwing", async () => {
    await auctionFor(source, 'active');
    expect(await CardsDB.deleteCardGuarded(source)).toEqual({ ok: false, reason: 'has_history' });
    expect(await exists(source)).toBe(true);
  });

  test("the forced delete removes everything and gives the top bidder their coins back", async () => {
    await db.update(users).set({ coins: 0 }).where(eq(users.id, bidder));
    await auctionFor(source, 'active', 200);
    await auctionFor(source, 'sold', 300);
    await shopRows(source);
    await db.insert(wishlist).values({ userId: bidder, cardId: source, position: 0 });
    const [session] = await db.insert(hipotecaSessions).values({ userId: seller, staffId: bidder, savedLuckModifier: 100 }).returning();
    fx.onCleanup(async () => { await db.delete(hipotecaSessions).where(eq(hipotecaSessions.id, session!.id)); });
    await db.insert(hipotecaHoldings).values({ sessionId: session!.id, cardId: source, count: 1, tradable: false });
    await db.insert(cardCustomizationSubmissions).values({
      userId: seller, cardId: source, mediaUrl: 'x', mediaType: 'photo', submitterPlatform: 'none', submitterPlatformId: 'x', submitterName: 'x', submitterChatId: 'x',
    });

    await CardsDB.forceDeleteCard(source);

    expect(await exists(source)).toBe(false);
    expect((await db.select().from(users).where(eq(users.id, bidder)))[0]!.coins).toBe(200);
  });
});
