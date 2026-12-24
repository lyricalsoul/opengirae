import { test, expect, describe, beforeAll, afterAll } from "bun:test";
import { TestFixtures, seedStorefront } from "@girae/tests";
import { db } from "../../index";
import { DiscotecaDB } from "../../discoteca";
import { StorefrontDB } from "../../storefront";

describe("StorefrontDB.getState", () => {
  const fx = new TestFixtures();
  let seeded: Awaited<ReturnType<typeof seedStorefront>>;

  beforeAll(async () => { seeded = await seedStorefront(fx); });
  afterAll(() => fx.cleanup());

  test("reads the singleton storefront row", async () => {
    const state = await StorefrontDB.getState();
    expect(state.id).toBe(seeded.id);
    expect(state.cardIds).toEqual(seeded.cardIds);
  });

  test("a new rotation has 3 legendary albums or singles, all different", async () => {
    await fx.discotecaEntry({ type: 'album', rarityId: (await DiscotecaDB.getEntryRarityIdWithClient(db as any, seeded.entryIds[0]!))! });
    await StorefrontDB.refresh();
    const { entryIds } = await StorefrontDB.getState();
    expect(new Set(entryIds).size).toBe(3);
    const entries = await DiscotecaDB.getEntriesByIds(entryIds);
    expect(entries.map(e => e.rarityName)).toEqual(['Lendário', 'Lendário', 'Lendário']);
  });
});
