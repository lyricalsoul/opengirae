import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { TestFixtures } from "@girae/tests";
import { and, eq } from "drizzle-orm";
import { db } from "../../index";
import { userCards, wishlist } from "../../schemas/cards";
import { userDiscoteca } from "../../schemas/discoteca";
import { tradeListings } from "../../schemas/tradeMarket";
import { users } from "../../schemas/users";
import { TradeMarketDB, type NewListing } from "../../tradeMarket";

describe("trade market listings", () => {
  const fx = new TestFixtures();
  let me: number, mine: number, wanted: number, wanted2: number, album: number;

  beforeEach(async () => {
    me = (await fx.user({ displayName: "Test Listing Owner" })).id;
    mine = (await fx.card({ name: `Test Listing Mine ${Bun.randomUUIDv7()}` })).id;
    wanted = (await fx.card({ name: `Test Listing Wanted ${Bun.randomUUIDv7()}` })).id;
    wanted2 = (await fx.card({ name: `Test Listing Wanted ${Bun.randomUUIDv7()}` })).id;
    album = (await fx.discotecaEntry({ type: 'album' })).id;
    await db.insert(userCards).values({ userId: me, cardId: mine, count: 2, tradable: true });
  });

  afterEach(() => fx.cleanup());

  const c = (cardId: number, count = 1) => ({ cardId, entryId: null, count });
  const e = (entryId: number, count = 1) => ({ cardId: null, entryId, count });
  const publish = (more: Partial<NewListing> = {}) => TradeMarketDB.publish(me, { givesTroco: true, wantsWishlist: false, give: [], options: [[c(wanted)]], ...more });

  test("publishes the whole troco list for a set, or an album", async () => {
    const result = await publish({ options: [[c(wanted, 3), c(wanted2)], [e(album)]] });
    expect(result.ok).toBe(true);
    const [listing] = await TradeMarketDB.getListings(me);
    expect(listing).toMatchObject({ givesTroco: true, wantsWishlist: false, give: [] });
    expect(listing!.options).toEqual([[c(wanted, 3), c(wanted2)], [e(album)]]);
    const days = (listing!.expiresAt.getTime() - Date.now()) / 86_400_000;
    expect(Math.round(days)).toBe(14);
  });

  test("giving an item marks it as trocável", async () => {
    await db.update(userCards).set({ tradable: false }).where(eq(userCards.userId, me));
    await db.insert(userDiscoteca).values({ userId: me, entryId: album, count: 1, tradable: false });
    expect((await publish({ givesTroco: false, give: [c(mine, 2), e(album)] })).ok).toBe(true);
    expect((await db.select().from(userCards).where(eq(userCards.userId, me)))[0]!.tradable).toBe(true);
    expect((await db.select().from(userDiscoteca).where(eq(userDiscoteca.userId, me)))[0]!.tradable).toBe(true);
  });

  test("a refused listing marks nothing", async () => {
    await db.update(userCards).set({ tradable: false }).where(eq(userCards.userId, me));
    expect(await publish({ givesTroco: false, give: [c(mine), c(wanted2)] })).toEqual({ ok: false, reason: 'not_owned' });
    expect((await db.select().from(userCards).where(eq(userCards.userId, me)))[0]!.tradable).toBe(false);
  });

  test("refuses what can't be traded", async () => {
    expect(await publish({ options: [] })).toEqual({ ok: false, reason: 'empty' });
    expect(await publish({ options: [[]] })).toEqual({ ok: false, reason: 'empty' });
    expect(await publish({ givesTroco: false, give: [] })).toEqual({ ok: false, reason: 'empty' });
    expect(await publish({ options: [[c(1)], [c(2)], [c(3)], [c(4)]] })).toEqual({ ok: false, reason: 'too_many' });
    expect(await publish({ givesTroco: false, give: [c(mine, 3)] })).toEqual({ ok: false, reason: 'not_owned' });
    expect(await publish({ givesTroco: false, give: [c(mine)], options: [[c(mine)]] })).toEqual({ ok: false, reason: 'both_sides' });
    expect(await publish({ options: [[c(2_000_000_000)]] })).toEqual({ ok: false, reason: 'not_found' });
    // an id that is only an album isn't a card
    expect(await publish({ options: [[e(2_000_000_000)]] })).toEqual({ ok: false, reason: 'not_found' });
  });

  test("the whole wishlist: once, and not while it's empty", async () => {
    expect(await publish({ options: [], wantsWishlist: true })).toEqual({ ok: false, reason: 'empty_wishlist' });
    await db.insert(wishlist).values({ userId: me, cardId: wanted, position: 0 });
    fx.onCleanup(async () => { await db.delete(wishlist).where(eq(wishlist.userId, me)); });
    expect((await publish({ options: [], wantsWishlist: true })).ok).toBe(true);
    expect(await publish({ options: [], wantsWishlist: true })).toEqual({ ok: false, reason: 'already_wants_wishlist' });
  });

  test("private and banned players can't publish", async () => {
    await db.update(users).set({ privacyMode: true }).where(eq(users.id, me));
    expect(await publish()).toEqual({ ok: false, reason: 'private' });
    await db.update(users).set({ privacyMode: false, isBanned: true }).where(eq(users.id, me));
    expect(await publish()).toEqual({ ok: false, reason: 'banned' });
  });

  test("5 open at most, even published at the same time", async () => {
    const results = await Promise.all(Array.from({ length: 7 }, () => publish()));
    expect(results.filter(r => r.ok)).toHaveLength(5);
    expect(results.find(r => !r.ok)).toEqual({ ok: false, reason: 'too_many_listings' });
    expect(await db.$count(tradeListings, and(eq(tradeListings.userId, me), eq(tradeListings.status, 'open')))).toBe(5);
  });

  test("only the owner closes it, and only once", async () => {
    const result = await publish();
    const listingId = result.ok ? result.listingId : 0;
    const other = (await fx.user({ displayName: "Test Listing Stranger" })).id;
    expect(await TradeMarketDB.closeListing(other, listingId)).toBe(false);
    expect(await TradeMarketDB.closeListing(me, listingId)).toBe(true);
    expect(await TradeMarketDB.closeListing(me, listingId)).toBe(false);
    expect(await TradeMarketDB.getListings(me)).toEqual([]);
  });
});
