import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { TestFixtures } from "@girae/tests";
import { eq } from "drizzle-orm";
import { db } from "../../index";
import { CardsDB } from "../../cards";
import { userCards, wishlist } from "../../schemas/cards";

describe("narrowing cards, collections and searches to a category", () => {
  const fx = new TestFixtures();
  let userId: number, music: number, tv: number, empty: number, songs: number, shows: number, singer: number, actor: number;

  beforeAll(async () => {
    userId = (await fx.user({ displayName: "Test Category Filter" })).id;
    const tag = Bun.randomUUIDv7();
    [music, tv, empty] = [(await fx.category({ name: `Filter Music ${tag}` })).id, (await fx.category({ name: `Filter TV ${tag}` })).id, (await fx.category({ name: `Filter Empty ${tag}` })).id];
    [songs, shows] = [(await fx.subcategory({ categoryId: music, name: "Filter Songs" })).id, (await fx.subcategory({ categoryId: tv, name: "Filter Shows" })).id];
    [singer, actor] = [(await fx.card({ name: "Filter Person Singer", subcategoryId: songs })).id, (await fx.card({ name: "Filter Person Actor", subcategoryId: shows })).id];
    await db.insert(userCards).values([{ userId, cardId: singer, count: 1 }, { userId, cardId: actor, count: 1 }]);
    await db.insert(wishlist).values({ userId, cardId: actor, position: 0 });
    fx.onCleanup(async () => {
      await db.delete(userCards).where(eq(userCards.userId, userId));
      await db.delete(wishlist).where(eq(wishlist.userId, userId));
    });
  });
  afterAll(() => fx.cleanup());

  test("the cards someone has, and the categories they have something of", async () => {
    const { rows, total } = await CardsDB.getUserOwnedCardsBySubcategory(userId, { categoryId: tv });
    expect([rows.map(r => r.subcategoryId), total]).toEqual([[shows], 1]);
    expect(rows[0]!.cards.map(c => c.id)).toEqual([actor]);
    expect((await CardsDB.getOwnedCategories(userId)).map(c => c.id)).toEqual([music, tv]);
    expect((await CardsDB.getUserOwnedCardsBySubcategory(userId, { categoryId: empty })).total).toBe(0);
  });

  test("collections, and how many are complete", async () => {
    const { rows, total } = await CardsDB.getUserCollectionProgress(userId, { categoryId: music });
    expect([rows.map(r => r.subcategoryId), total]).toEqual([[songs], 1]);
    expect(await CardsDB.getUserCollectionStats(userId, music)).toEqual({ completed: 1, total: 1 });
    expect(await CardsDB.getUserCollectionStats(userId, empty)).toEqual({ completed: 0, total: 0 });
  });

  test("the search over every card", async () => {
    const { rows, total } = await CardsDB.searchAllCardsPaginated({ query: "Filter Person", categoryId: music });
    expect([rows.map(r => r.id), total]).toEqual([[singer], 1]);
    expect((await CardsDB.searchAllCardsPaginated({ query: "Filter Person" })).total).toBe(2);
  });
});
