import { test, expect, describe, beforeAll, afterAll } from "bun:test";
import { TestFixtures } from "@girae/tests";
import { db } from "../../index";
import { userCards } from "../../schemas/cards";
import { eq } from "drizzle-orm";
import { CardsDB } from "../../cards";

describe("CardsDB.addUserCard under concurrency", () => {
  const fx = new TestFixtures();
  let userId: number;
  let cardId: number;

  beforeAll(async () => {
    userId = (await fx.user({ displayName: "Test Concurrent Card" })).id;
    cardId = (await fx.card({ name: "Test Concurrent First Copy" })).id;
    fx.onCleanup(async () => { await db.delete(userCards).where(eq(userCards.userId, userId)); });
  });

  afterAll(() => fx.cleanup());

  test("simultaneous first copies are all granted, each reporting its own previousCount", async () => {
    const granted = await Promise.all(Array.from({ length: 5 }, () => CardsDB.addUserCard(userId, cardId, 1)));

    expect(granted.map(g => g!.previousCount).sort()).toEqual([0, 1, 2, 3, 4]);
    const [row] = await db.select().from(userCards).where(eq(userCards.userId, userId));
    expect(row!.count).toBe(5);
  });
});
