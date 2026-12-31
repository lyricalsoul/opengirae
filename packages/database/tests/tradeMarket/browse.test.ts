import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { TestFixtures } from "@girae/tests";
import { eq } from "drizzle-orm";
import { db } from "../../index";
import { cardSubcategories, userCards, wishlist } from "../../schemas/cards";
import { discotecaWishlist, userDiscoteca } from "../../schemas/discoteca";
import { users } from "../../schemas/users";
import { TradeBrowseDB } from "../../tradeBrowse";
import { TradeMarketDB, type NewListing } from "../../tradeMarket";
import type { TradeItem } from "../../tradeRules";

const c = (cardId: number, count = 1): TradeItem => ({ cardId, entryId: null, count });
const e = (entryId: number, count = 1): TradeItem => ({ cardId: null, entryId, count });
const page = { limit: 20, offset: 0 };

describe("what the market screens show", () => {
  // the rarities outlive each test's own rows
  const [base, fx] = [new TestFixtures(), new TestFixtures()];
  let common: number, rare: number, me: number, ana: number, wish: number, theirWish: number, rareOne: number, album: number;

  beforeAll(async () => {
    common = (await base.rarity({ name: `Test Browse Common ${Bun.randomUUIDv7()}`, weight: 70 })).id;
    rare = (await base.rarity({ name: `Test Browse Rare ${Bun.randomUUIDv7()}`, weight: 5 })).id;
  });
  afterEach(() => fx.cleanup());
  afterAll(() => base.cleanup());

  const card = async (name: string, rarityId = common) => (await fx.card({ name, rarityId })).id;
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
  const own = (userId: number, cardId: number, count = 1, tradable = true) => db.insert(userCards).values({ userId, cardId, count, tradable });
  const want = (userId: number, cardId: number, position = 0) => db.insert(wishlist).values({ userId, cardId, position });
  const list = async (userId: number, more: Partial<NewListing> = { wantsWishlist: true }) => {
    const result = await TradeMarketDB.publish(userId, { givesTroco: true, wantsWishlist: false, give: [], options: [], ...more });
    if (!result.ok) throw new Error(result.reason);
    return result.listingId;
  };
  const names = (rows: { name: string }[]) => rows.map(r => r.name);

  // ana has what i want and wants what i have
  beforeEach(async () => {
    [me, ana] = [await player("Test Browse Me"), await player("Test Browse Ana")];
    [wish, theirWish, rareOne] = [await card("Browse Água"), await card("Browse Minha"), await card("Browse Rara", rare)];
    album = (await fx.discotecaEntry({ artistId: (await fx.discotecaArtist({ name: "Browse Artista" })).id, name: "Browse Disco", rarityId: common })).id;
    await own(me, theirWish, 3);
    await want(me, wish);
    await own(ana, wish);
    await own(ana, rareOne);
    await db.insert(userDiscoteca).values({ userId: ana, entryId: album, count: 2, tradable: true });
    await want(ana, theirWish);
  });

  describe("a list of items", () => {
    test("puts what i want first, then the rarest", async () => {
      const { rows, total } = await TradeBrowseDB.getItems({ troco: ana }, { ...page, wishedBy: me });
      expect(names(rows)).toEqual(["Browse Água", "Browse Rara", "Browse Disco"]);
      expect(total).toBe(3);
      expect(rows[0]).toMatchObject({ cardId: wish, entryId: null, wished: true, owned: 1, weight: 70 });
      expect(rows[2]).toMatchObject({ cardId: null, entryId: album, wished: false, owned: 2, artistName: "Browse Artista" });
    });

    test("leaves out what isn't up for trade", async () => {
      await db.update(userCards).set({ tradable: false }).where(eq(userCards.cardId, rareOne));
      expect((await TradeBrowseDB.getItems({ troco: ana }, page)).total).toBe(2);
    });

    test("can show only what i want", async () => {
      expect(names((await TradeBrowseDB.getItems({ troco: ana }, { ...page, wishedBy: me, onlyWished: true })).rows)).toEqual(["Browse Água"]);
    });

    test("the search ignores accents, and finds an album by its artist", async () => {
      expect(names((await TradeBrowseDB.getItems({ troco: ana }, { ...page, query: "browse agua" })).rows)).toEqual(["Browse Água"]);
      expect(names((await TradeBrowseDB.getItems('everything', { ...page, query: "browse artista" })).rows)).toEqual(["Browse Disco"]);
      expect((await TradeBrowseDB.getItems({ troco: ana }, { ...page, query: "%" })).total).toBe(0);
      expect(await TradeBrowseDB.getItems('everything', page)).toEqual({ rows: [], total: 0 });
    });

    test("comes a page at a time", async () => {
      const { rows, total } = await TradeBrowseDB.getItems({ troco: ana }, { wishedBy: me, limit: 1, offset: 1 });
      expect([names(rows), total]).toEqual([["Browse Rara"], 3]);
    });

    test("a category shows only its own items, and only categories with something are offered", async () => {
      const [music, tv] = [(await fx.category({ name: `Browse Música ${Bun.randomUUIDv7()}` })).id, (await fx.category({ name: `Browse TV ${Bun.randomUUIDv7()}` })).id];
      const inBoth = [music, tv].map(async categoryId => (await fx.subcategory({ categoryId, name: `Browse Sub ${Bun.randomUUIDv7()}` })).id);
      const again = (await fx.subcategory({ categoryId: music, name: `Browse Sub ${Bun.randomUUIDv7()}` })).id;
      // two subcategories of the same category still count once
      await db.insert(cardSubcategories).values([...await Promise.all(inBoth), again].map(subcategoryId => ({ cardId: wish, subcategoryId })));
      fx.onCleanup(async () => { await db.delete(cardSubcategories).where(eq(cardSubcategories.cardId, wish)); });

      const inCategory = async (category: number | 'discoteca') => names((await TradeBrowseDB.getItems({ troco: ana }, { ...page, category })).rows);
      expect(await inCategory(music)).toEqual(["Browse Água"]);
      expect(await inCategory('discoteca')).toEqual(["Browse Disco"]);
      expect(await TradeBrowseDB.getItemCategories({ troco: ana }, {})).toMatchObject([{ id: music, count: 1 }, { id: tv, count: 1 }, { id: null, count: 1 }]);
      expect(await TradeBrowseDB.getItemCategories({ troco: ana }, { query: "disco" })).toMatchObject([{ id: null, count: 1 }]);
      expect(await TradeBrowseDB.getItemCategories('everything', {})).toEqual([]);
    });

    test("the wishlist keeps its own order", async () => {
      await want(me, rareOne, 1);
      expect(names((await TradeBrowseDB.getItems({ wishlist: me }, page)).rows)).toEqual(["Browse Água", "Browse Rara"]);
    });
  });

  test("the market shows a few items of each side and how many there are", async () => {
    const listing = await list(ana);
    const [row] = await TradeBrowseDB.getMarket(me, page);
    expect(row).toMatchObject({ listingId: listing, name: "Test Browse Ana", receives: 1, even: true, give: { total: 1 }, receive: { total: 3 } });
    expect(names(row!.give.items)).toEqual(["Browse Minha"]);
    expect(row!.receive.items[0]).toMatchObject({ name: "Browse Água" });
  });

  test("a listing that gives a set shows the whole set", async () => {
    await want(me, rareOne, 1);
    await list(ana, { givesTroco: false, give: [c(wish), e(album, 2)], options: [[c(theirWish, 2)]] });
    const [row] = await TradeBrowseDB.getMarket(me, page);
    expect(row).toMatchObject({ receive: { items: [{ cardId: wish }, { entryId: album, count: 2 }], total: null }, give: { items: [{ cardId: theirWish, count: 2 }], total: 1 } });
  });

  test("the others show too, even with nothing i want", async () => {
    await db.delete(wishlist).where(eq(wishlist.userId, me));
    const listing = await list(ana);
    expect((await TradeBrowseDB.getOthers(me, { limit: 60 })).rows).toEqual([expect.objectContaining({ listingId: listing, receives: 0 })]);
  });

  describe("trading with someone", () => {
    test("shows the listing with how many copies i have of each thing", async () => {
      const missing = await card("Browse Falta");
      const listingId = await list(ana, { wantsWishlist: true, options: [[c(theirWish, 2)], [c(missing)]] });
      const trade = await TradeBrowseDB.getTrade(me, { listingId });
      expect(trade).toMatchObject({ partner: { id: ana, name: "Test Browse Ana" }, offer: null, listing: { id: listingId, wantsWishlist: true, give: null, options: [[{ cardId: theirWish, count: 2, owned: 3 }], [{ cardId: missing, owned: 0 }]] } });
    });

    test("someone private or banned can't be opened, unless they made me an offer", async () => {
      expect(await TradeBrowseDB.getTrade(me, { partnerId: ana })).toMatchObject({ partner: { id: ana }, listing: null });
      const sent = await TradeMarketDB.sendOffer(ana, { toUserId: me, given: [c(wish)], picked: [c(theirWish)] });
      if (!sent.ok) throw new Error(sent.reason);
      await db.update(users).set({ privacyMode: true }).where(eq(users.id, ana));
      expect(await TradeBrowseDB.getTrade(me, { offerId: sent.offerId })).toMatchObject({ partner: { id: ana }, offer: { id: sent.offerId, theirs: [{ cardId: wish }], mine: [{ cardId: theirWish, owned: 3 }] } });
      expect(await TradeBrowseDB.canTrade(me, ana)).toBe(true);
      const other = await player("Test Browse Other");
      expect(await TradeBrowseDB.getTrade(other, { offerId: sent.offerId })).toBeNull();
      expect(await TradeBrowseDB.getTrade(other, { partnerId: ana })).toBeNull();
      expect(await TradeBrowseDB.canTrade(other, ana)).toBe(false);
      expect(await TradeBrowseDB.getTrade(me, { partnerId: me })).toBeNull();
    });
  });

  test("who has an item: listings first, never myself or someone private", async () => {
    const [bia, caio] = [await player("Test Browse Bia"), await player("Test Browse Caio")];
    for (const id of [bia, caio, me]) await own(id, wish);
    const listingId = await list(ana);
    await db.update(users).set({ privacyMode: true }).where(eq(users.id, caio));
    const { rows, total } = await TradeBrowseDB.whoHas(me, c(wish), page);
    expect(rows.map(r => [r.userId, r.listingId])).toEqual([[ana, listingId], [bia, null]]);
    expect(total).toBe(2);
    // the listing gives something else
    await TradeMarketDB.closeListing(ana, listingId);
    await list(ana, { givesTroco: false, give: [c(rareOne)], options: [[c(theirWish)]] });
    expect((await TradeBrowseDB.whoHas(me, c(wish), page)).rows.find(r => r.userId === ana)?.listingId).toBeNull();
  });

  test("my listings and offers come with the names and images of the items", async () => {
    await list(ana, { options: [[c(theirWish)]] });
    expect(await TradeBrowseDB.getListings(ana)).toMatchObject([{ options: [[{ cardId: theirWish, name: "Browse Minha" }]], give: [] }]);
    expect(await TradeBrowseDB.getShelf(ana)).toMatchObject({ troco: { total: 3 }, wishlist: { total: 1, items: [{ name: "Browse Minha" }] } });
    const sent = await TradeMarketDB.sendOffer(me, { toUserId: ana, given: [c(theirWish, 2)], picked: [e(album)] });
    expect(sent.ok).toBe(true);
    expect(await TradeBrowseDB.getOffers(ana, 'received', page)).toMatchObject({ total: 1, rows: [{ otherName: "Test Browse Me", from: [{ name: "Browse Minha", count: 2 }], to: [{ name: "Browse Disco" }] }] });
  });

  test("cards to give: everything i have but records, tradable or not, by their wish list and repeated", async () => {
    const mine = await card("Browse Presa");
    await own(me, mine, 1, false);
    await db.insert(userDiscoteca).values({ userId: me, entryId: album, count: 2 });
    const cards = async (more = {}) => names((await TradeBrowseDB.getItems({ owned: me }, { wishedBy: ana, onlyCards: true, ...page, ...more })).rows).sort();
    expect(await cards()).toEqual(["Browse Minha", "Browse Presa"]);
    expect(await cards({ onlyWished: true })).toEqual(["Browse Minha"]);
    expect(await cards({ onlyRepeated: true })).toEqual(["Browse Minha"]);
    expect(await cards({ query: "presa" })).toEqual(["Browse Presa"]);
  });
});
