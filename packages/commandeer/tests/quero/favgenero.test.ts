import { test, expect, describe, beforeAll, afterAll } from "bun:test";
import { bootstrapCommandeerWorkers, fakeCtx, sentMessages, TestFixtures, waitFor } from "@girae/tests";
import { DiscotecaDB } from "@girae/database/discoteca";
import { UsersDB } from "@girae/database/users";
import FavgeneroCommand from "../../commands/discoteca/favgenero";

describe("/favgenero", () => {
  const fx = new TestFixtures();
  const authorId = `test-favgenero-${Bun.randomUUIDv7()}`;
  const genreName = `Zzzyx Gênero ${Bun.randomUUIDv7().slice(-6)}`;
  let userId: number, albumsId: number, singlesId: number;

  beforeAll(async () => {
    await bootstrapCommandeerWorkers();
    userId = (await fx.user({ displayName: "Test Favgenero", platform: 'telegram', platformId: authorId })).id;
    const genreId = (await fx.discotecaGenre({ name: genreName })).id;
    albumsId = (await fx.discotecaSubcategory({ genreId, name: `Álbuns de ${genreName}`, isAlbum: true, emoji: '💽' })).id;
    singlesId = (await fx.discotecaSubcategory({ genreId, name: `Singles de ${genreName}`, isAlbum: false, emoji: '🎵' })).id;
    fx.onCleanup(async () => { await DiscotecaDB.removeFromGoals(userId, [albumsId, singlesId]); });
  });

  afterAll(() => fx.cleanup());

  async function run(...args: string[]): Promise<string> {
    const start = sentMessages.length;
    await FavgeneroCommand.execute(fakeCtx({ name: 'favgenero', authorId, args, platform: 'telegram' }));
    await waitFor(() => sentMessages.length > start);
    const message = sentMessages.at(-1)!;
    return message.text ?? message.content ?? message.caption ?? '';
  }

  test("with none, says so and shows how to add one", async () => {
    const text = await run();
    expect(text).toContain('Nenhum gênero ainda');
    expect(text).toContain('/favgenero');
  });

  test("a name turns one variant on, and the same name turns it off", async () => {
    expect(await run(...`Álbuns de ${genreName}`.split(' '))).toContain('adicionado');
    expect(await DiscotecaDB.getGoalIds(userId)).toEqual([albumsId]);
    expect(await run(...`Álbuns de ${genreName}`.split(' '))).toContain('removido');
    expect(await DiscotecaDB.getGoalIds(userId)).toEqual([]);
  });

  test("the genre's name alone matches both, and changes nothing", async () => {
    const text = await run(...genreName.split(' '));
    expect(text).toContain(String(albumsId));
    expect(text).toContain(String(singlesId));
    expect(await DiscotecaDB.getGoalIds(userId)).toEqual([]);
  });

  test("several ids at once are each switched, and an unknown one stops them all", async () => {
    await DiscotecaDB.addToGoals(userId, albumsId);
    expect(await run(String(albumsId), '999999')).toContain('999999');
    expect(await DiscotecaDB.getGoalIds(userId)).toEqual([albumsId]);

    await run(String(albumsId), String(singlesId));
    expect(await DiscotecaDB.getGoalIds(userId)).toEqual([singlesId]);
    expect(await run()).toContain(`Singles de ${genreName}`);
  });

  test("favorites follow the player when accounts are merged", async () => {
    const other = await fx.user({ displayName: "Test Favgenero Other" });
    await DiscotecaDB.addToGoals(other.id, [albumsId, singlesId]);
    await DiscotecaDB.addToGoals(userId, singlesId);
    await UsersDB.mergeUsers(userId, other.id);
    expect((await DiscotecaDB.getGoalIds(userId)).sort()).toEqual([albumsId, singlesId].sort());
  });
});
