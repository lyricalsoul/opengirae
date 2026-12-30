import { test, expect, beforeAll, afterAll } from "bun:test";
import { TestFixtures } from "@girae/tests";
import { db } from "../../index";
import { cards, categories } from "../../schemas/cards";
import { CardsDB } from "../../cards";
import { eq } from "drizzle-orm";

const fx = new TestFixtures();
let userId: number, categoryId: number, full: number, bare: number, drawn: number;

beforeAll(async () => {
  userId = (await fx.user({ displayName: "Test Draw Page" })).id;
  categoryId = (await fx.category({ name: "Test Draw Page" })).id;
  full = (await fx.subcategory({ categoryId, name: "Test Draw Page Full" })).id;
  bare = (await fx.subcategory({ categoryId, name: "Test Draw Page Bare" })).id;
  for (const n of [1, 2, 3]) {
    const card = await fx.card({ name: `Test Draw Page ${n}`, subcategoryId: full });
    await db.update(cards).set({ imageUrl: `https://cdn.example/${n}.webp` }).where(eq(cards.id, card.id));
    drawn = card.id;
  }
  await db.update(cards).set({ imageUrl: null }).where(eq(cards.id, (await fx.card({ name: "Test Draw Page Bare", subcategoryId: bare })).id));
  await CardsDB.addUserCard(userId, drawn, 0);
  await CardsDB.addCardDrawHistory(userId, drawn, categoryId, full);
});
afterAll(() => fx.cleanup());

test("samples: never more than asked, only cards with a picture, the same on every visit", async () => {
  const of = () => CardsDB.getSampleCards("category", [categoryId], 2);
  const first = await of();
  expect(first).toHaveLength(2);
  expect(first.every(c => c.groupId === categoryId && c.imageUrl)).toBe(true);
  expect(await of()).toEqual(first);
  expect(await CardsDB.getSampleCards("collection", [bare], 2)).toEqual([]);
  expect(await CardsDB.getSampleCards("collection", [], 2)).toEqual([]);
});

test("progress counts this player's cards in each collection", async () => {
  const progress = await CardsDB.getCollectionProgress(userId, [full, bare]);
  expect(progress.find(p => p.id === full)).toMatchObject({ owned: 1, total: 3, isGoal: false });
  expect(progress.find(p => p.id === bare)).toMatchObject({ owned: 0, total: 1 });
});

test("nothing of an event that hasn't started", async () => {
  await db.update(categories).set({ eventVisibleFrom: new Date(Date.now() + 3_600_000) }).where(eq(categories.id, categoryId));
  try {
    expect(await CardsDB.getSampleCards("category", [categoryId], 2)).toEqual([]);
    expect(await CardsDB.getCollectionProgress(userId, [full])).toEqual([]);
  } finally {
    await db.update(categories).set({ eventVisibleFrom: null }).where(eq(categories.id, categoryId));
  }
});

test("the last cards drawn", async () => {
  expect(await CardsDB.getLastDrawn(userId, 4)).toMatchObject([{ id: drawn }]);
});
