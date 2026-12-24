import { test, expect, describe, beforeAll, afterAll, beforeEach } from "bun:test";
import { TestFixtures } from "@girae/tests";
import { eq } from "drizzle-orm";
import { db } from "../../index";
import { users } from "../../schemas/users";
import { userCards, cardDrawHistory } from "../../schemas/cards";
import { userDiscoteca, discotecaSubcategories } from "../../schemas/discoteca";
import { DISCOTECA_CATEGORY_ID } from "../../constants";
import { DiscotecaDB } from "../../discoteca";
import { GachaLogic } from "../../gacha";

describe("GachaLogic.runBulkDraws with the discoteca", () => {
  const fx = new TestFixtures();
  const BOTH: ('album' | 'single')[] = ['album', 'single'];
  let userId: number, categoryId: number, albumsId: number, singlesId: number;

  beforeAll(async () => {
    userId = (await fx.user({ displayName: "Test Bulk Disco" })).id;
    categoryId = (await fx.category({ name: `Test Bulk Disco Category ${Date.now()}` })).id;
    const subcategoryId = (await fx.subcategory({ categoryId, name: `Test Bulk Disco Sub ${Date.now()}` })).id;
    await fx.card({ name: "Test Bulk Disco Card", subcategoryId });
    albumsId = (await fx.discotecaSubcategory({ isAlbum: true })).id;
    singlesId = (await fx.discotecaSubcategory({ isAlbum: false })).id;
    const album = (await fx.discotecaEntry({ type: 'album' })).id;
    const single = (await fx.discotecaEntry({ type: 'single' })).id;
    await DiscotecaDB.setEntryGenres(album, [albumsId]);
    await DiscotecaDB.setEntryGenres(single, [singlesId]);
    fx.onCleanup(wipe);
  });
  afterAll(() => fx.cleanup());

  async function wipe() {
    await db.delete(cardDrawHistory).where(eq(cardDrawHistory.userId, userId));
    await db.delete(userCards).where(eq(userCards.userId, userId));
    await db.delete(userDiscoteca).where(eq(userDiscoteca.userId, userId));
  }
  const usedDraws = () => db.select({ n: users.usedDraws }).from(users).where(eq(users.id, userId)).then(r => r[0]!.n);
  const owned = async () => (await db.select().from(userDiscoteca).where(eq(userDiscoteca.userId, userId))).reduce((n, r) => n + r.count, 0);

  beforeEach(async () => {
    await wipe();
    await db.update(users).set({ usedDraws: 0, maxDraws: 100 }).where(eq(users.id, userId));
  });

  test("a run of only the discoteca gives entries, spends one draw each and touches no card", async () => {
    const { draws, countsByCard, countsByEntry } = await GachaLogic.runBulkDraws(userId, Array(20).fill(DISCOTECA_CATEGORY_ID), 100, 1, undefined, { types: BOTH, favoriteIds: new Set() });
    expect(draws).toHaveLength(20);
    expect(draws.every(d => d.entryType)).toBe(true);
    expect(countsByCard).toEqual([]);
    expect(countsByEntry.reduce((n, c) => n + c.newCount - c.previousCount, 0)).toBe(20);
    expect(await owned()).toBe(20);
    expect(await usedDraws()).toBe(20);
    expect(await db.select().from(userCards).where(eq(userCards.userId, userId))).toEqual([]);
  });

  test("asking for singles never gives an album", async () => {
    const { draws } = await GachaLogic.runBulkDraws(userId, Array(20).fill(DISCOTECA_CATEGORY_ID), 100, 1, undefined, { types: ['single'], favoriteIds: new Set() });
    expect(new Set(draws.map(d => d.entryType))).toEqual(new Set(['single']));
  });

  test("a favorite genre is picked whenever it's rolled", async () => {
    // heavy, so it comes up however many genres the database has
    await db.update(discotecaSubcategories).set({ rarityModifier: 5000 }).where(eq(discotecaSubcategories.id, albumsId));
    const { draws } = await GachaLogic.runBulkDraws(userId, Array(100).fill(DISCOTECA_CATEGORY_ID), 100, 1, undefined, { types: ['album'], favoriteIds: new Set([albumsId]) });
    for (const d of draws) expect(d.isFromFavorite).toBe(d.subcategoryId === albumsId);
    expect(draws.some(d => d.isFromFavorite)).toBe(true);
  });

  test("a mixed run keeps cards and entries apart, even when their ids are the same", async () => {
    const order = Array.from({ length: 20 }, (_, i) => i % 2 ? categoryId : DISCOTECA_CATEGORY_ID);
    const { draws, countsByCard, countsByEntry } = await GachaLogic.runBulkDraws(userId, order, 100, 1, undefined, { types: BOTH, favoriteIds: new Set() });
    const gained = (list: { previousCount: number; newCount: number }[]) => list.reduce((n, c) => n + c.newCount - c.previousCount, 0);
    expect(draws).toHaveLength(20);
    expect(gained(countsByCard)).toBe(10);
    expect(gained(countsByEntry)).toBe(10);
    expect(await owned()).toBe(10);
    // a genre id says nothing about a collection of cards, so only the cards go in the history
    expect(await db.select().from(cardDrawHistory).where(eq(cardDrawHistory.userId, userId))).toHaveLength(10);
  });

  test("two runs at once can't use more than the draws there are", async () => {
    await db.update(users).set({ maxDraws: 15 }).where(eq(users.id, userId));
    const run = () => GachaLogic.runBulkDraws(userId, Array(15).fill(DISCOTECA_CATEGORY_ID), 100, 1, undefined, { types: BOTH, favoriteIds: new Set() });
    const [a, b] = await Promise.all([run(), run()]);
    expect(a.draws.length + b.draws.length).toBe(15);
    expect(await usedDraws()).toBe(15);
    expect(await owned()).toBe(15);
  });
});
