import { test, expect, describe, beforeAll, afterAll } from "bun:test";
import { TestFixtures } from "@girae/tests";
import { and, eq } from "drizzle-orm";
import { db } from "../../index";
import { userCards } from "../../schemas/cards";
import { CardsDB } from "../../cards";

describe("CardsDB.getCativeiroEligibleCards", () => {
  const fx = new TestFixtures();
  let userId: number;
  let rarityId: number;
  let cardBelowId: number;
  let cardAtId: number;
  let categoryId: number;
  let subcategoryId: number;

  beforeAll(async () => {
    userId = (await fx.user({ displayName: "Test Cativeiro Eligibility" })).id;
    rarityId = (await fx.rarity({ name: "Test Cativeiro Rarity", cativeiroThreshold: 5 })).id;
    categoryId = (await fx.category({ name: "Test Cativeiro Category" })).id;
    subcategoryId = (await fx.subcategory({ categoryId, name: "Test Cativeiro Sub" })).id;

    cardBelowId = (await fx.card({ name: "Test Cativeiro Below", rarityId, subcategoryId })).id;
    cardAtId = (await fx.card({ name: "Test Cativeiro At", rarityId, subcategoryId })).id;

    await fx.ownCard(userId, cardBelowId, 4); // one short of the threshold
    await fx.ownCard(userId, cardAtId, 5); // exactly at the threshold
  });

  afterAll(() => fx.cleanup());

  test("excludes a card one copy short of the rarity's threshold", async () => {
    const { rows } = await CardsDB.getCativeiroEligibleCards(userId);
    expect(rows.some(r => r.id === cardBelowId)).toBe(false);
  });

  test("includes a card exactly at the rarity's threshold", async () => {
    const { rows, total } = await CardsDB.getCativeiroEligibleCards(userId);
    const row = rows.find(r => r.id === cardAtId);
    expect(row).toBeDefined();
    expect(row?.ownedCount).toBe(5);
    expect(total).toBe(1);
  });

  test("falls back to the category's emoji when the subcategory has none set", async () => {
    const { rows } = await CardsDB.getCativeiroEligibleCards(userId);
    const row = rows.find(r => r.id === cardAtId);
    const category = await CardsDB.getCategory(categoryId);
    expect(row?.subcategoryEmoji).toBe(category?.emoji);
  });

  test("includes the card's main subcategory name and default image URL", async () => {
    const { rows } = await CardsDB.getCativeiroEligibleCards(userId);
    const row = rows.find(r => r.id === cardAtId);
    const card = await CardsDB.getCardWithDetails(cardAtId);
    expect(row?.subcategoryName).toBe("Test Cativeiro Sub");
    expect(row?.imageUrl).toBe(card?.imageUrl);
  });

  test("lists only the cards with a video, a photo, or no customization at all", async () => {
    const ownerId = (await fx.user({ displayName: "Test Cativeiro Filters" })).id;
    const custom = { video: { customMediaUrl: 'https://example.com/a.mp4', customMediaType: 'video' as const }, photo: { customMediaUrl: 'https://example.com/a.jpg', customMediaType: 'photo' as const }, emoji: { customEmoji: '💎' }, none: undefined };
    const ids: Record<string, number> = {};
    for (const [name, values] of Object.entries(custom)) {
      ids[name] = (await fx.card({ name: `Test Cativeiro ${name}`, rarityId, subcategoryId })).id;
      await fx.ownCard(ownerId, ids[name]!, 5);
      if (values) await db.update(userCards).set(values).where(and(eq(userCards.userId, ownerId), eq(userCards.cardId, ids[name]!)));
    }

    for (const filter of ['video', 'photo', 'none'] as const) {
      const { rows, total, counts } = await CardsDB.getCativeiroEligibleCards(ownerId, { filter });
      expect(rows.map(r => r.id)).toEqual([ids[filter]!]);
      expect(total).toBe(4);
      expect(counts).toEqual({ video: 1, photo: 1, none: 1 });
    }
  });
});
