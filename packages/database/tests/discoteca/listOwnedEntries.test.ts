import { test, expect, describe, beforeAll, afterAll } from "bun:test";
import { TestFixtures } from "@girae/tests";
import { eq } from "drizzle-orm";
import { db } from "../../index";
import { userDiscoteca } from "../../schemas/discoteca";
import { DiscotecaDB } from "../../discoteca";

describe("DiscotecaDB.listOwnedEntries", () => {
  const fx = new TestFixtures();
  let userId: number, a: number, b: number, single: number;

  beforeAll(async () => {
    userId = (await fx.user({ displayName: "Test Owned Entries" })).id;
    const artistId = (await fx.discotecaArtist({ name: `Test Cantóra ${Bun.randomUUIDv7()}` })).id;
    b = (await fx.discotecaEntry({ name: "B álbum", artistId, type: 'album' })).id;
    a = (await fx.discotecaEntry({ name: "A disco", artistId, type: 'album' })).id;
    single = (await fx.discotecaEntry({ name: "A música", artistId, type: 'single' })).id;
    const gone = (await fx.discotecaEntry({ name: "A antigo", artistId, type: 'album' })).id;
    await fx.discotecaEntry({ name: "A de ninguém", artistId, type: 'album' });
    fx.onCleanup(async () => { await db.delete(userDiscoteca).where(eq(userDiscoteca.userId, userId)); });
    for (const id of [a, b, single]) await DiscotecaDB.addUserDiscoteca(userId, id);
    await db.insert(userDiscoteca).values({ userId, entryId: gone, count: 0 });
  });

  afterAll(() => fx.cleanup());

  const ids = async (type: 'album' | 'single', opts = {}) => (await DiscotecaDB.listOwnedEntries(userId, type, opts)).rows.map(r => r.id);

  test("only owned entries of the type, by name", async () => {
    expect(await ids('album')).toEqual([a, b]);
    expect(await ids('single')).toEqual([single]);
  });

  test("searches the name and the artist, ignoring accents", async () => {
    expect(await ids('album', { query: "album" })).toEqual([b]);
    expect(await ids('album', { query: "cantora" })).toEqual([a, b]);
  });

  test("pages keep the full total", async () => {
    const page = await DiscotecaDB.listOwnedEntries(userId, 'album', { limit: 1, offset: 1 });
    expect(page.rows.map(r => r.id)).toEqual([b]);
    expect(page.total).toBe(2);
  });
});
