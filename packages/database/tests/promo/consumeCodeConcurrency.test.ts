import { test, expect, describe, afterAll } from "bun:test";
import { TestFixtures } from "@girae/tests";
import { eq } from "drizzle-orm";
import { db } from "../../index";
import { PromoDB } from "../../promo";
import { promoCodes, promoCodeRedemptions } from "../../schemas/promo";
import { users } from "../../schemas/users";

describe("PromoDB.consumeCode under concurrency", () => {
  const fx = new TestFixtures();
  afterAll(() => fx.cleanup());

  const makeCode = async (maxUses: number | null) => {
    const code = `T${Bun.randomUUIDv7().replaceAll('-', '').slice(-8)}`.toUpperCase();
    const [row] = await db.insert(promoCodes).values({ code, maxUses, rewards: { luckModifier: 1 }, expiresAt: new Date(Date.now() + 60_000) }).returning();
    fx.onCleanup(async () => {
      await db.delete(promoCodeRedemptions).where(eq(promoCodeRedemptions.promoCodeId, row!.id));
      await db.delete(promoCodes).where(eq(promoCodes.id, row!.id));
    });
    return code;
  };

  test("a code with one use left goes to one of several users", async () => {
    const code = await makeCode(1);
    const ids = await Promise.all([1, 2, 3, 4, 5].map(async i => (await fx.user({ displayName: `Test Promo Race ${i}` })).id));
    const results = await Promise.all(ids.map(id => PromoDB.consumeCode(code, id)));
    expect(results.filter(r => r.ok).length).toBe(1);
    expect(results.filter(r => !r.ok && r.reason === 'max_uses').length).toBe(4);
  });

  test("one user redeeming several times at once is rewarded once and told why", async () => {
    const code = await makeCode(null);
    const { id } = await fx.user({ displayName: "Test Promo Double" });
    const [before] = await db.select().from(users).where(eq(users.id, id));
    const results = await Promise.all([1, 2, 3, 4, 5].map(() => PromoDB.consumeCode(code, id)));
    const [after] = await db.select().from(users).where(eq(users.id, id));
    expect(results.filter(r => !r.ok && r.reason === 'already_redeemed').length).toBe(4);
    expect(after!.luckModifier - before!.luckModifier).toBe(1);
  });
});
