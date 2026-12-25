import { test, expect, describe, beforeAll, afterAll } from "bun:test";
import { TestFixtures } from "@girae/tests";
import { db } from "../../index";
import { userCards } from "../../schemas/cards";
import { eq } from "drizzle-orm";
import { CardsDB } from "../../cards";

describe("CardsDB.getDuplicateCards", () => {
  const fx = new TestFixtures();
  let userId: number;
  let singleCardId: number, duplicateCardId: number;

  beforeAll(async () => {
    userId = (await fx.user({ displayName: "Test Duplicates" })).id;
    singleCardId = (await fx.card({ name: "Duplicate Cards Single" })).id;
    duplicateCardId = (await fx.card({ name: "Duplicate Cards Duped" })).id;

    await db.insert(userCards).values([
      { userId, cardId: singleCardId, count: 1 },
      { userId, cardId: duplicateCardId, count: 2 },
    ]);
    fx.onCleanup(async () => { await db.delete(userCards).where(eq(userCards.userId, userId)); });
  });

  afterAll(() => fx.cleanup());

  test("excludes cards owned only once and includes cards owned more than once", async () => {
    const result = await CardsDB.getDuplicateCards(userId);
    expect(result.rows.some(c => c.id === singleCardId)).toBe(false);
    expect(result.rows.some(c => c.id === duplicateCardId)).toBe(true);
    expect(result.total).toBe(1);
  });

  test("the most copies come first, and a category narrows it down", async () => {
    const [one, other] = [await fx.category(), await fx.category()];
    const inCategory = async (categoryId: number, count: number) => {
      const sub = await fx.subcategory({ categoryId, name: `Dup Sub ${Bun.randomUUIDv7()}` });
      const { id } = await fx.card({ name: `Dup ${count}`, subcategoryId: sub.id });
      await db.insert(userCards).values({ userId, cardId: id, count });
      return id;
    };
    const [three, nine, five] = [await inCategory(one.id, 3), await inCategory(other.id, 9), await inCategory(one.id, 5)];
    expect((await CardsDB.getDuplicateCards(userId)).rows.map(c => c.id)).toEqual([nine, five, three, duplicateCardId]);
    const narrowed = await CardsDB.getDuplicateCards(userId, { categoryId: one.id });
    expect([narrowed.rows.map(c => c.id), narrowed.total]).toEqual([[five, three], 2]);
    const counts = await CardsDB.getDuplicateCategories(userId);
    expect(counts.find(c => c.categoryId === one.id)?.count).toBe(2);
    expect(counts.reduce((sum, c) => sum + c.count, 0)).toBe(4);
  });
});
