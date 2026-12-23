import { test, expect, describe, beforeAll, afterAll } from "bun:test";
import { TestFixtures } from "@girae/tests";
import { VanitiesDB } from "../../vanities";
import { UsersDB } from "../../users";
import { CardsDB } from "../../cards";

// rows that tie on the sorted column need a fixed order, or a page can repeat a row from the one before
describe("paged lists keep tied rows in id order", () => {
  const fx = new TestFixtures();
  const tag = `PagedOrder${Date.now()}`;
  const itemIds: number[] = [], userIds: number[] = [], cardIds: number[] = [], subcategoryIds: number[] = [];

  beforeAll(async () => {
    const categoryId = (await fx.category()).id;
    for (let i = 0; i < 12; i++) {
      itemIds.push((await fx.storeItem({ title: `${tag} ${i}`, type: 'background', price: 0 })).id);
      userIds.push((await fx.user({ displayName: tag })).id);
      const subcategoryId = (await fx.subcategory({ categoryId, name: `${tag} ${i}` })).id;
      subcategoryIds.push(subcategoryId);
      cardIds.push((await fx.card({ name: tag, subcategoryId })).id);
    }
  });

  afterAll(() => fx.cleanup());

  async function pages(fetch: (offset: number) => Promise<{ rows: { id: number }[] }>) {
    const ids: number[] = [];
    for (let offset = 0; offset < 12; offset += 3) ids.push(...(await fetch(offset)).rows.map(r => r.id));
    return ids;
  }

  test("store items by popularity", async () => {
    const ids = await pages(offset => VanitiesDB.listStoreItemsByPopularity('background', { query: tag, limit: 3, offset }));
    expect(ids).toEqual(itemIds.toReversed());
  });

  test("users, cards and subcategories sorted by a tied column", async () => {
    const opts = { query: tag, limit: 3, sortDir: 'desc' as const };
    expect(await pages(offset => UsersDB.listUsers({ ...opts, offset, sortField: 'coins' }))).toEqual(userIds);
    expect(await pages(offset => CardsDB.listCardsForAdmin({ ...opts, offset, sortField: 'rarityModifier' }))).toEqual(cardIds);
    expect(await pages(offset => CardsDB.listSubcategoriesForAdmin({ ...opts, offset, sortField: 'rarityModifier' }))).toEqual(subcategoryIds);
  });
});
