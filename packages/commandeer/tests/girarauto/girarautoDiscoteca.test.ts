import { test, expect, describe, beforeAll, afterAll, beforeEach } from "bun:test";
import { fakeCtx, sentMessages, TestFixtures, waitFor } from "@girae/tests";
import { eq } from "drizzle-orm";
import { db } from "@girae/database/index";
import { users } from "@girae/database/schemas/users";
import { userCards, cardDrawHistory } from "@girae/database/schemas/cards";
import { userDiscoteca, discotecaEntries } from "@girae/database/schemas/discoteca";
import { CardsDB } from "@girae/database/cards";
import { DiscotecaDB } from "@girae/database/discoteca";
import { SettingsDB } from "@girae/database/settings";
import GirarAutoCommand, { discotecaTypes } from "../../commands/cards/girarauto";

test("the discoteca words are read in both languages, with or without accents", () => {
  expect(discotecaTypes('Discoteca')).toEqual(['album', 'single']);
  for (const word of ['álbuns', 'albuns', 'album', 'albums']) expect(discotecaTypes(word)).toEqual(['album']);
  for (const word of ['singles', 'SINGLE']) expect(discotecaTypes(word)).toEqual(['single']);
  expect(discotecaTypes('música')).toBeUndefined();
});

describe("/girarauto and the discoteca", () => {
  const fx = new TestFixtures();
  const authorId = `test-girarauto-disco-${Bun.randomUUIDv7()}`;
  let userId: number, albumsId: number, collectionId: number, wasEnabled: boolean;

  beforeAll(async () => {
    await import("@girae/answerer/index");
    wasEnabled = await SettingsDB.isDiscotecaEnabled();
    userId = (await fx.user({ displayName: "Test Girarauto Disco", platform: 'telegram', platformId: authorId })).id;
    albumsId = (await fx.discotecaSubcategory({ isAlbum: true })).id;
    const singlesId = (await fx.discotecaSubcategory({ isAlbum: false })).id;
    await DiscotecaDB.setEntryGenres((await fx.discotecaEntry({ type: 'album' })).id, [albumsId]);
    await DiscotecaDB.setEntryGenres((await fx.discotecaEntry({ type: 'single' })).id, [singlesId]);
    const categoryId = (await fx.category()).id;
    collectionId = (await fx.subcategory({ categoryId, name: `Test Girarauto Disco ${Date.now()}` })).id;
    await fx.card({ name: "Test Girarauto Disco Card", subcategoryId: collectionId });
    fx.onCleanup(async () => { await wipe(); await SettingsDB.setDiscotecaEnabled(wasEnabled); });
  });
  afterAll(() => fx.cleanup());

  async function wipe() {
    await DiscotecaDB.removeFromGoals(userId, albumsId);
    await CardsDB.removeFromGoals(userId, collectionId);
    await db.delete(cardDrawHistory).where(eq(cardDrawHistory.userId, userId));
    await db.delete(userCards).where(eq(userCards.userId, userId));
    await db.delete(userDiscoteca).where(eq(userDiscoteca.userId, userId));
  }
  beforeEach(async () => {
    await wipe();
    await SettingsDB.setDiscotecaEnabled(true);
    await db.update(users).set({ usedDraws: 0, maxDraws: 24 }).where(eq(users.id, userId));
  });

  async function run(...args: string[]): Promise<string> {
    const start = sentMessages.length;
    await GirarAutoCommand.execute(fakeCtx({ name: 'girarauto', authorId, args, platform: 'telegram', workflowID: Bun.randomUUIDv7() }));
    await waitFor(() => sentMessages.length > start);
    const message = sentMessages.at(-1)!;
    return message.text ?? message.content ?? message.caption ?? '';
  }
  const entries = () => db.select({ type: discotecaEntries.type, count: userDiscoteca.count }).from(userDiscoteca)
    .innerJoin(discotecaEntries, eq(discotecaEntries.id, userDiscoteca.entryId)).where(eq(userDiscoteca.userId, userId));
  const sum = (rows: { count: number }[]) => rows.reduce((n, r) => n + r.count, 0);

  test("'álbuns' draws only albums, with no favorites needed", async () => {
    const text = await run('6', 'álbuns');
    expect(text).toContain('💽');
    const got = await entries();
    expect(sum(got)).toBe(6);
    expect(new Set(got.map(e => e.type))).toEqual(new Set(['album']));
  });

  test("with only favorite genres, /girarauto draws from the discoteca", async () => {
    await DiscotecaDB.addToGoals(userId, albumsId);
    await run('4');
    expect(sum(await entries())).toBe(4);
  });

  test("with both kinds of favorites the draws are split", async () => {
    await DiscotecaDB.addToGoals(userId, albumsId);
    await CardsDB.addToGoals(userId, collectionId);
    await run('6');
    expect(sum(await entries())).toBe(3);
    expect(sum(await db.select({ count: userCards.count }).from(userCards).where(eq(userCards.userId, userId)))).toBe(3);
  });

  test("without favorite genres nothing changes: only cards", async () => {
    await CardsDB.addToGoals(userId, collectionId);
    await run('4');
    expect(await entries()).toEqual([]);
  });

  test("turned off, it is refused by name, left out of the rotation, and spends nothing", async () => {
    await SettingsDB.setDiscotecaEnabled(false);
    await DiscotecaDB.addToGoals(userId, albumsId);
    expect(await run('4', 'discoteca')).toContain('Não dá para girar');
    expect(await run('4')).toContain('não dá para girar agora');
    expect(await entries()).toEqual([]);
    expect((await db.select({ n: users.usedDraws }).from(users).where(eq(users.id, userId)))[0]!.n).toBe(0);
  });
});
