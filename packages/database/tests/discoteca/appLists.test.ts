import { test, expect, describe, beforeAll, afterAll } from "bun:test";
import { TestFixtures } from "@girae/tests";
import { eq } from "drizzle-orm";
import { db } from "../../index";
import { discotecaGenreGoals, discotecaGenres, discotecaWishlist, userDiscoteca } from "../../schemas/discoteca";
import { DiscotecaDB } from "../../discoteca";

describe("the lists the mini app shows", () => {
  const fx = new TestFixtures();
  const tag = Bun.randomUUIDv7();
  let userId: number, artistId: number, genreId: number, mine: number, missing: number, rare: number;

  beforeAll(async () => {
    userId = (await fx.user({ displayName: "Test Disco App Lists" })).id;
    artistId = (await fx.discotecaArtist({ name: `Test Cantóra ${tag}` })).id;
    const common = (await fx.rarity({ name: `Test Common ${tag}`, weight: 90 })).id;
    const rarest = (await fx.rarity({ name: `Test Rare ${tag}`, weight: 1 })).id;
    mine = (await fx.discotecaEntry({ name: "A álbum", artistId, type: 'album', rarityId: common })).id;
    missing = (await fx.discotecaEntry({ name: "B álbum", artistId, type: 'album', rarityId: common })).id;
    rare = (await fx.discotecaEntry({ name: "C single", artistId, type: 'single', rarityId: rarest })).id;
    const genre = await DiscotecaDB.createGenre(`Test Genre ${tag}`);
    genreId = (await DiscotecaDB.createSubcategory(genre!.id, `Álbuns de ${tag}`, '🎧', true))!.id;
    await DiscotecaDB.setEntryGenres(mine, [genreId]);
    await DiscotecaDB.setEntryGenres(missing, [genreId]);
    fx.onCleanup(async () => {
      await db.delete(discotecaGenreGoals).where(eq(discotecaGenreGoals.userId, userId));
      await db.delete(discotecaWishlist).where(eq(discotecaWishlist.userId, userId));
      await db.delete(userDiscoteca).where(eq(userDiscoteca.userId, userId));
      await db.delete(discotecaGenres).where(eq(discotecaGenres.id, genre!.id));
    });
    await DiscotecaDB.addUserDiscoteca(userId, mine);
    await db.update(userDiscoteca).set({ tradable: true, customEmoji: '🎸', customMediaUrl: 'https://example.com/mine.jpg', customMediaType: 'photo' }).where(eq(userDiscoteca.userId, userId));
  });
  afterAll(() => fx.cleanup());

  test("an artist's works, rarest first, one page at a time", async () => {
    const all = await DiscotecaDB.getArtistEntriesPage(artistId, userId, 10, 0);
    expect(all.rows.map(r => r.id)).toEqual([rare, mine, missing]);
    expect(all).toMatchObject({ total: 3, owned: 1, filteredTotal: 3 });
    const page = await DiscotecaDB.getArtistEntriesPage(artistId, userId, 1, 1, { ownedFilter: 'missing' });
    expect(page.rows.map(r => r.id)).toEqual([missing]);
    expect(page).toMatchObject({ total: 3, owned: 1, filteredTotal: 2 });
  });

  test("the owner's photo and emoji replace the originals, other players see the cover", async () => {
    const row = async (viewer: number) => (await DiscotecaDB.getEntriesForGenre(genreId, viewer, 10, 0)).rows.find(r => r.id === mine)!;
    expect(await row(userId)).toMatchObject({ imageUrl: 'https://example.com/mine.jpg', customEmoji: '🎸', tradable: true, ownedCount: 1 });
    expect(await row(0)).toMatchObject({ customEmoji: null, tradable: false, ownedCount: 0 });
    expect((await row(0)).imageUrl).not.toBe('https://example.com/mine.jpg');
  });

  test("searches the name and the artist, ignoring accents", async () => {
    const ids = async (query: string) => (await DiscotecaDB.searchEntriesPage(userId, query, 10, 0)).rows.map(r => r.id);
    expect(await ids(`cantora ${tag}`)).toEqual([rare, mine, missing]);
    expect((await DiscotecaDB.getEntriesByType('album', userId, 10, 0, { ownedFilter: 'owned', query: 'album' })).rows.map(r => r.id)).toEqual([mine]);
  });

  test("progress in each genre and with each artist", async () => {
    await DiscotecaDB.addToGoals(userId, genreId);
    const genres = await DiscotecaDB.getGenreProgress(userId, { query: tag });
    expect(genres).toMatchObject({ total: 1, rows: [{ id: genreId, name: `🎧 Álbuns de ${tag}`, owned: 1, total: 2, isGoal: true }] });
    const artists = await DiscotecaDB.getArtistProgress(userId, { query: `cantora ${tag}` });
    expect(artists).toMatchObject({ total: 1, rows: [{ id: artistId, owned: 1, total: 3 }] });
  });

  test("a new order of the wish list is saved", async () => {
    await DiscotecaDB.addToWishlist(userId, [mine, missing, rare]);
    await DiscotecaDB.reorderWishlist(userId, [rare, mine, missing]);
    expect((await DiscotecaDB.getWishlist(userId)).rows.map(r => r.id)).toEqual([rare, mine, missing]);
  });
});
