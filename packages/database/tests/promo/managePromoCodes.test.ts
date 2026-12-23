import { test, expect, describe, beforeAll, afterAll } from "bun:test";
import { TestFixtures } from "@girae/tests";
import { PromoDB } from "../../promo";

describe("PromoDB admin methods", () => {
  const fx = new TestFixtures();
  let userId: number;

  beforeAll(async () => { userId = (await fx.user({ displayName: "Test Promo Admin" })).id; });
  afterAll(() => fx.cleanup());

  test("creates a code, counts its uses and deletes it with them", async () => {
    const { id, code } = await PromoDB.createPromoCode({ rewards: { coins: 10 }, expiresAt: new Date(Date.now() + 60_000), maxUses: 5 });
    try {
      expect(code).toMatch(/^[A-Z0-9]{6}$/);
      expect((await PromoDB.consumeCode(code, userId)).ok).toBe(true);
      expect((await PromoDB.listPromoCodes()).find(c => c.id === id)).toMatchObject({ code, maxUses: 5, redemptions: 1 });
    } finally {
      await PromoDB.deletePromoCode(id);
    }
    expect(await PromoDB.getPromoCode(code)).toBeUndefined();
    expect(await PromoDB.getRedemptionCount(id)).toBe(0);
  });
});
