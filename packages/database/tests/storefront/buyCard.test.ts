import { test, expect, describe, beforeAll, afterAll } from "bun:test";
import { TestFixtures, caught, seedStorefront } from "@girae/tests";
import { db } from "../../index";
import { users } from "../../schemas/users";
import { userCards } from "../../schemas/cards";
import { userDiscoteca } from "../../schemas/discoteca";
import { storefrontPurchases } from "../../schemas/storefront";
import { eq, and, inArray } from "drizzle-orm";
import { StorefrontDB, StorefrontUnavailableError } from "../../storefront";
import { EconomyDB } from "../../economy";
import { UsersDB } from "../../users";

describe("StorefrontDB.buy", () => {
  const fx = new TestFixtures();
  let userId: number;
  let cardId: number;
  let entryId: number;
  let storefrontId: number;
  const PRICE = 50000;

  beforeAll(async () => {
    userId = (await fx.user({ displayName: "Test Buy Storefront Card" })).id;
    await db.update(users).set({ coins: 200000 }).where(eq(users.id, userId));

    const state = await seedStorefront(fx);
    storefrontId = state.id;
    cardId = state.cardIds[0]!;
    entryId = state.entryIds[0]!;

    fx.onCleanup(async () => {
      await db.delete(storefrontPurchases).where(and(eq(storefrontPurchases.storefrontId, storefrontId), eq(storefrontPurchases.userId, userId)));
      await db.delete(userCards).where(and(eq(userCards.userId, userId), eq(userCards.cardId, cardId)));
      await db.delete(userDiscoteca).where(eq(userDiscoteca.userId, userId));
    });
  });

  afterAll(() => fx.cleanup());

  test("a successful purchase spends coins, grants the card, and credits the treasury", async () => {
    const incomeRate = await EconomyDB.getIncomeInflationRate();
    const beforeUser = await db.select().from(users).where(eq(users.id, userId)).then(r => r[0]!);
    const beforeEconomy = await EconomyDB.getState();

    const result = await StorefrontDB.buy(userId, { cardId }, storefrontId, PRICE, incomeRate);
    expect(result.ok).toBe(true);

    const [user] = await db.select().from(users).where(eq(users.id, userId));
    expect(beforeUser.coins - user!.coins).toBeGreaterThanOrEqual(PRICE);

    const [owned] = await db.select().from(userCards).where(and(eq(userCards.userId, userId), eq(userCards.cardId, cardId)));
    expect(owned!.count).toBe(1);

    const after = await EconomyDB.getState();
    expect(after.treasuryBalance - beforeEconomy.treasuryBalance).toBe(PRICE);
  });

  test("buying the same card again in the same rotation throws (already bought)", async () => {
    const incomeRate = await EconomyDB.getIncomeInflationRate();
    const before = await db.select().from(users).where(eq(users.id, userId)).then(r => r[0]!);

    expect(await caught(StorefrontDB.buy(userId, { cardId }, storefrontId, PRICE, incomeRate))).toBeInstanceOf(StorefrontUnavailableError);

    const after = await db.select().from(users).where(eq(users.id, userId)).then(r => r[0]!);
    expect(after.coins).toBe(before.coins);
  });

  test("insufficient funds returns a clean false, no throw", async () => {
    await db.update(users).set({ coins: 100 }).where(eq(users.id, userId));
    const incomeRate = await EconomyDB.getIncomeInflationRate();

    const result = await StorefrontDB.buy(userId, { cardId }, storefrontId, PRICE, incomeRate);
    expect(result).toEqual({ ok: false, reason: 'insufficient_funds' });
  });

  test("a stale storefrontId (rotation moved on) is rejected", async () => {
    await db.update(users).set({ coins: 200000 }).where(eq(users.id, userId));
    const incomeRate = await EconomyDB.getIncomeInflationRate();

    expect(await caught(StorefrontDB.buy(userId, { cardId }, storefrontId + 999999, PRICE, incomeRate))).toBeInstanceOf(StorefrontUnavailableError);
  });

  test("an album is sold once per rotation, and what isn't on sale charges nothing", async () => {
    await db.update(users).set({ coins: 200000 }).where(eq(users.id, userId));
    const coins = async () => (await db.select().from(users).where(eq(users.id, userId)))[0]!.coins;
    const buy = (target: { entryId: number } | { cardId: number }, rotation = storefrontId) => StorefrontDB.buy(userId, target, rotation, PRICE, 1);

    expect(await buy({ entryId })).toEqual({ ok: true });
    expect(await coins()).toBe(200000 - PRICE);
    expect((await db.select().from(userDiscoteca).where(eq(userDiscoteca.userId, userId))).map(r => [r.entryId, r.count])).toEqual([[entryId, 1]]);

    expect(await caught(buy({ entryId }))).toBeInstanceOf(StorefrontUnavailableError);
    expect(await caught(buy({ entryId }, storefrontId + 999999))).toBeInstanceOf(StorefrontUnavailableError);
    // card ids and entry ids repeat, so an album can't be bought as a card
    expect(await caught(buy({ cardId: entryId }))).toBeInstanceOf(StorefrontUnavailableError);
    expect(await coins()).toBe(200000 - PRICE);
  });

  test("merging accounts that bought the same album keeps one purchase", async () => {
    const [main, other] = [await fx.user({ displayName: "Test Store Merge" }), await fx.user({ displayName: "Test Store Merge 2" })];
    fx.onCleanup(async () => { await db.delete(storefrontPurchases).where(inArray(storefrontPurchases.userId, [main.id, other.id])); });
    await db.insert(storefrontPurchases).values([main, other].map(u => ({ userId: u.id, entryId, storefrontId })));
    await db.insert(storefrontPurchases).values({ userId: other.id, cardId, storefrontId });
    await UsersDB.mergeUsers(main.id, other.id);
    const kept = await db.select().from(storefrontPurchases).where(eq(storefrontPurchases.userId, main.id));
    expect(kept.map(p => [p.cardId, p.entryId]).toSorted()).toEqual([[cardId, null], [null, entryId]].toSorted());
  });
});
