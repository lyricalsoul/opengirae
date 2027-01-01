import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { TestFixtures } from "@girae/tests";
import { and, eq, inArray } from "drizzle-orm";
import { db } from "../../index";
import { userCards, wishlist } from "../../schemas/cards";
import { discotecaWishlist, userDiscoteca } from "../../schemas/discoteca";
import { tradeOfferItems, tradeOffers } from "../../schemas/tradeMarket";
import { users } from "../../schemas/users";
import { TradeBrowseDB } from "../../tradeBrowse";
import { TradeMarketDB, type NewListing } from "../../tradeMarket";
import type { TradeItem } from "../../tradeRules";

const c = (cardId: number, count = 1): TradeItem => ({ cardId, entryId: null, count });
const e = (entryId: number, count = 1): TradeItem => ({ cardId: null, entryId, count });

describe("the market", () => {
  // the rarities outlive each test's own rows
  const [base, fx] = [new TestFixtures(), new TestFixtures()];
  let common: number, rare: number, me: number, ana: number, wish: number, theirWish: number;

  beforeAll(async () => {
    common = (await base.rarity({ name: `Test Pages Common ${Bun.randomUUIDv7()}`, weight: 70 })).id;
    rare = (await base.rarity({ name: `Test Pages Rare ${Bun.randomUUIDv7()}`, weight: 5 })).id;
  });
  afterEach(() => fx.cleanup());
  afterAll(() => base.cleanup());

  const card = async (rarityId = common) => (await fx.card({ name: `Test Pages Card ${Bun.randomUUIDv7()}`, rarityId })).id;
  const player = async (name: string) => {
    const { id } = await fx.user({ displayName: name });
    fx.onCleanup(async () => {
      await db.delete(userCards).where(eq(userCards.userId, id));
      await db.delete(userDiscoteca).where(eq(userDiscoteca.userId, id));
      await db.delete(wishlist).where(eq(wishlist.userId, id));
      await db.delete(discotecaWishlist).where(eq(discotecaWishlist.userId, id));
    });
    return id;
  };
  const own = (userId: number, ...ids: number[]) => db.insert(userCards).values(ids.map(cardId => ({ userId, cardId, count: 1, tradable: true })));
  const want = (userId: number, ...ids: number[]) => db.insert(wishlist).values(ids.map((cardId, position) => ({ userId, cardId, position })));
  const list = async (userId: number, more: Partial<NewListing> = { wantsWishlist: true }) => {
    const result = await TradeMarketDB.publish(userId, { givesTroco: true, wantsWishlist: false, give: [], options: [], ...more });
    if (!result.ok) throw new Error(result.reason);
    return result.listingId;
  };
  const market = (userId = me) => TradeMarketDB.getMarket(userId, { limit: 20, offset: 0 });
  const others = async (userId = me) => (await TradeMarketDB.getOtherListings(userId, { limit: 60 })).rows.map(l => l.listingId);
  const matchesOf = (listingId: number) => db.select().from(tradeOffers).where(and(eq(tradeOffers.listingId, listingId), eq(tradeOffers.kind, 'match')));

  // ana has what i want and wants what i have
  beforeEach(async () => {
    [me, ana] = [await player("Test Pages Me"), await player("Test Pages Ana")];
    [wish, theirWish] = [await card(), await card()];
    await own(me, theirWish);
    await want(me, wish);
    await own(ana, wish);
    await want(ana, theirWish);
  });

  describe("who has something from my wishlist", () => {
    test("shows both sides of what we could trade", async () => {
      const listing = await list(ana);
      expect(await market()).toEqual([expect.objectContaining({ listingId: listing, userId: ana, receives: 1, gives: 1, even: true })]);
    });

    test("one row for each item i want, from the listing that fits best", async () => {
      const [bia, second, spare, rareOne, unwanted] = [await player("Test Pages Bia"), await card(), await card(), await card(rare), await card()];
      await want(me, second, rareOne);
      await own(bia, wish, second, rareOne, unwanted);
      // ana takes one thing i have, bia two
      await own(me, spare);
      await want(bia, theirWish, spare);
      const hers = await list(ana);
      const fixed = await list(ana, { givesTroco: false, give: [c(wish)], options: [[c(theirWish)]] });
      const troco = await list(bia);
      const { rows, total } = await TradeBrowseDB.getWished(me, { limit: 20, offset: 0 });
      // bia's commonest thing is as common as what i'd give, so hers can settle at once
      expect(rows.map(r => [r.cardId, r.from.listingId])).toEqual([[wish, troco], [second, troco], [rareOne, troco]]);
      expect(rows[0]!.from.give).toMatchObject({ total: 2 });
      expect(total).toBe(3);
      expect((await TradeBrowseDB.getWished(me, { limit: 2, offset: 2 })).rows.map(r => r.cardId)).toEqual([rareOne]);

      await TradeMarketDB.closeListing(bia, troco);
      await TradeMarketDB.closeListing(ana, hers);
      expect((await TradeBrowseDB.getWished(me, { limit: 20, offset: 0 })).rows.map(r => [r.cardId, r.from.listingId])).toEqual([[wish, fixed]]);
      await db.update(users).set({ privacyMode: true }).where(eq(users.id, ana));
      expect(await TradeBrowseDB.getWished(me, { limit: 20, offset: 0 })).toEqual({ rows: [], total: 0 });
    });

    test("a trade opened for an item brings it only while they have it up for trade", async () => {
      const [listingId, locked] = [await list(ana), await card()];
      await db.insert(userCards).values({ userId: ana, cardId: locked, count: 1, tradable: false });
      const wantOf = async (cardId: number) => (await TradeBrowseDB.getTrade(me, { listingId, want: [{ cardId, entryId: null }] }))!.want.map(i => [i.cardId, i.owned]);
      expect(await wantOf(wish)).toEqual([[wish, 1]]);
      expect(await wantOf(locked)).toEqual([]);
    });

    test("an offer opens for both players and nobody else", async () => {
      const sent = await TradeMarketDB.sendOffer(me, { toUserId: ana, given: [c(theirWish)], picked: [c(wish)] });
      if (!sent.ok) throw new Error(sent.reason);
      const seen = async (userId: number) => (({ box, mine, theirs }) => [box, mine[0]!.cardId, mine[0]!.owned, theirs[0]!.cardId])((await TradeBrowseDB.getOffer(userId, sent.offerId))!);
      expect(await seen(me)).toEqual(["sent", theirWish, 1, wish]);
      expect(await seen(ana)).toEqual(["received", wish, 1, theirWish]);
      const bia = await player("Test Pages Bia");
      expect(await TradeBrowseDB.getOffer(bia, sent.offerId)).toBeNull();
      expect([await TradeBrowseDB.waitingBetween(me, ana), await TradeBrowseDB.waitingBetween(ana, me), await TradeBrowseDB.waitingBetween(me, bia)]).toEqual([sent.offerId, sent.offerId, null]);
    });

    test("whoever has the most comes first, but only when it can be traded at once", async () => {
      const [bia, caio] = [await player("Test Pages Bia"), await player("Test Pages Caio")];
      const [second, third, rareOne, rareTwo, rareThree] = [await card(), await card(), await card(rare), await card(rare), await card(rare)];
      await want(me, second, third, rareOne, rareTwo, rareThree);
      await own(bia, wish, second, third);
      await want(bia, theirWish);
      await own(caio, rareOne, rareTwo, rareThree);
      await want(caio, theirWish);
      for (const id of [ana, bia, caio]) await list(id);
      expect((await market()).map(r => [r.userId, r.even])).toEqual([[bia, true], [ana, true], [caio, false]]);
    });

    test("albums count too, and never as the card with the same id", async () => {
      const album = (await fx.discotecaEntry({ type: 'album', rarityId: common })).id;
      const bia = await player("Test Pages Bia");
      await db.insert(userDiscoteca).values({ userId: bia, entryId: album, count: 1, tradable: true });
      await want(bia, theirWish);
      await list(bia);
      expect(await market()).toEqual([]);
      await db.insert(discotecaWishlist).values({ userId: me, entryId: album, position: 0 });
      expect((await market()).map(r => r.userId)).toEqual([bia]);
    });

    test("a listing that asks for a set needs every item of it", async () => {
      const other = await card();
      const listing = await list(ana, { options: [[c(theirWish), c(other)]] });
      expect(await market()).toEqual([]);
      await own(me, other);
      expect((await market()).map(r => r.listingId)).toEqual([listing]);
    });

    test("a listing with its own items shows when one is on my wishlist", async () => {
      const listing = await list(ana, { givesTroco: false, give: [c(wish)], options: [[c(theirWish)]] });
      expect((await market()).map(r => r.listingId)).toEqual([listing]);
      // hidden while ana doesn't have the item
      await db.delete(userCards).where(eq(userCards.userId, ana));
      expect(await market()).toEqual([]);
    });

    test("not mine, nor from someone private, banned or whose item isn't trocável", async () => {
      await list(ana);
      await want(me, theirWish);
      await list(me);
      expect((await market()).map(r => r.userId)).toEqual([ana]);
      await db.update(users).set({ privacyMode: true }).where(eq(users.id, ana));
      expect(await market()).toEqual([]);
      await db.update(users).set({ privacyMode: false, isBanned: true }).where(eq(users.id, ana));
      expect(await market()).toEqual([]);
      await db.update(users).set({ isBanned: false }).where(eq(users.id, ana));
      await db.update(userCards).set({ tradable: false }).where(eq(userCards.userId, ana));
      expect(await market()).toEqual([]);
    });
  });

  describe("other listings i can answer", () => {
    test("newest first, by set or wishlist, without the ones already above", async () => {
      const [bia, caio] = [await player("Test Pages Bia"), await player("Test Pages Caio")];
      await own(bia, await card());
      await own(caio, await card());
      await want(caio, theirWish);
      const [above, first, second] = [await list(ana), await list(bia, { options: [[c(theirWish)]] }), await list(caio)];
      const ids = await others();
      expect(ids.filter(id => [above, first, second].includes(id))).toEqual([second, first]);
    });

    test("continues from the last one seen", async () => {
      const bia = await player("Test Pages Bia");
      await own(bia, await card());
      const [first, second] = [await list(bia, { options: [[c(theirWish)]] }), await list(bia, { options: [[c(theirWish)]] })];
      const newest = await TradeMarketDB.getOtherListings(me, { limit: 1 });
      expect(newest).toMatchObject({ rows: [{ listingId: second }], next: second });
      const page = await TradeMarketDB.getOtherListings(me, { before: second, limit: 1 });
      expect(page).toMatchObject({ rows: [{ listingId: first }], next: first });
    });
  });

  describe("matches", () => {
    test("offers the exact terms, with an item they want", async () => {
      const listing = await list(me);
      await list(ana);
      expect(await TradeMarketDB.createMatches(listing)).toBe(1);
      const [match] = await matchesOf(listing);
      expect(match).toMatchObject({ fromUserId: me, toUserId: ana, status: 'waiting', notifiedAt: null });
      const items = await db.select().from(tradeOfferItems).where(eq(tradeOfferItems.offerId, match!.id));
      expect(items.map(i => [i.side, i.cardId, i.count]).sort()).toEqual([['from', theirWish, 1], ['to', wish, 1]]);
      expect((await TradeMarketDB.acceptOffer(ana, match!.id)).ok).toBe(true);
    });

    test("only players with a listing of their own, and never twice", async () => {
      const listing = await list(me);
      expect(await TradeMarketDB.createMatches(listing)).toBe(0);
      await list(ana);
      expect(await TradeMarketDB.createMatches(listing)).toBe(1);
      expect(await TradeMarketDB.createMatches(listing)).toBe(0);
      // publishing again doesn't start over
      await TradeMarketDB.closeListing(me, listing);
      expect(await TradeMarketDB.createMatches(await list(me))).toBe(0);
    });

    test("nothing that would need an approval", async () => {
      await db.delete(userCards).where(eq(userCards.userId, me));
      const rareOne = await card(rare);
      await own(me, rareOne);
      await want(ana, rareOne);
      await list(ana);
      // ana would get a rare for a common
      expect(await TradeMarketDB.createMatches(await list(me))).toBe(0);
    });

    test("never the same card on both sides", async () => {
      await want(me, theirWish);
      await own(ana, theirWish);
      await db.delete(userCards).where(eq(userCards.cardId, wish));
      await list(ana);
      expect(await TradeMarketDB.createMatches(await list(me, { givesTroco: false, wantsWishlist: true, give: [c(theirWish)] }))).toBe(0);
    });

    test("a set, and items of the listing's own", async () => {
      const other = await card();
      await own(ana, other);
      await list(ana);
      const listing = await list(me, { givesTroco: false, give: [c(theirWish)], options: [[c(wish), c(other)]] });
      expect(await TradeMarketDB.createMatches(listing)).toBe(1);
      const [match] = await matchesOf(listing);
      const items = await db.select().from(tradeOfferItems).where(eq(tradeOfferItems.offerId, match!.id));
      expect(items.filter(i => i.side === 'to').map(i => i.cardId!).sort()).toEqual([wish, other].sort());
    });

    test("prefers what is as rare as what i get", async () => {
      const [rareWish, rareTheirs] = [await card(rare), await card(rare)];
      await own(ana, rareWish);
      await own(me, rareTheirs);
      await want(ana, rareTheirs);
      await db.delete(wishlist).where(eq(wishlist.userId, me));
      await want(me, rareWish);
      await list(ana);
      const listing = await list(me);
      await TradeMarketDB.createMatches(listing);
      const [match] = await matchesOf(listing);
      const items = await db.select().from(tradeOfferItems).where(eq(tradeOfferItems.offerId, match!.id));
      expect(items.find(i => i.side === 'from')!.cardId).toBe(rareTheirs);
    });

    test("3 at a time, and 5 a day for one person", async () => {
      for (let i = 0; i < 4; i++) {
        const id = await player(`Test Pages Extra ${i}`);
        await own(id, wish);
        await want(id, theirWish);
        await list(id);
      }
      await list(ana);
      const listing = await list(me);
      expect(await TradeMarketDB.createMatches(listing)).toBe(3);

      const busy = (await matchesOf(listing))[0]!.toUserId;
      const rest = await player("Test Pages Rest");
      await db.insert(tradeOffers).values(Array.from({ length: 5 }, () => ({ fromUserId: rest, toUserId: busy, kind: 'match' as const, expiresAt: new Date(Date.now() + 60_000) })));
      await own(rest, theirWish);
      await want(rest, wish);
      const restListing = await list(rest);
      while (await TradeMarketDB.createMatches(restListing)) { /* until nobody is left */ }
      expect((await matchesOf(restListing)).map(m => m.toUserId)).not.toContain(busy);
    });

    test("not a connected account, nor someone private", async () => {
      await list(ana);
      const listing = await list(me);
      const connectionId = crypto.randomUUID();
      await db.update(users).set({ connectionId }).where(inArray(users.id, [me, ana]));
      expect(await TradeMarketDB.createMatches(listing)).toBe(0);
      await db.update(users).set({ connectionId: null, privacyMode: true }).where(eq(users.id, ana));
      expect(await TradeMarketDB.createMatches(listing)).toBe(0);
    });
  });
});
