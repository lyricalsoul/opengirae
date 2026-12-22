import { test, expect, describe, afterAll } from "bun:test";
import { TestFixtures } from "@girae/tests";
import { eq } from "drizzle-orm";
import { db } from "../../index";
import { VanitiesDB } from "../../vanities";
import { boughtItems } from "../../schemas/vanities";
import { users } from "../../schemas/users";

describe("VanitiesDB.buyItem under concurrency", () => {
  const fx = new TestFixtures();
  afterAll(() => fx.cleanup());

  test("double-clicking buy charges once and reports the rest as already owned", async () => {
    const { id: userId } = await fx.user({ displayName: "Test Double Buy" });
    const item = await fx.storeItem({ type: 'background', price: 10, title: `Test Double Buy ${Date.now()}` } as any);
    fx.onCleanup(async () => { await db.delete(boughtItems).where(eq(boughtItems.userId, userId)); });
    await db.update(users).set({ coins: 1_000_000 }).where(eq(users.id, userId));
    const results = await Promise.all([1, 2, 3, 4, 5].map(() => VanitiesDB.buyItem(userId, item.id)));
    expect(results.filter(r => r.ok).length).toBe(1);
    expect(results.filter(r => !r.ok && r.reason === 'already_owned').length).toBe(4);
  });
});
