import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { eq, inArray } from "drizzle-orm";
import { TestFixtures } from "@girae/tests";
import { db } from "../../index";
import { CardsDB } from "../../cards";
import { FoldersDB } from "../../folders";
import { folderNameProblem, MAX_FOLDER_ITEMS, MAX_FOLDERS } from "../../folderRules";
import { UsersDB } from "../../users";
import { auditLogs } from "../../schemas/audit";
import { cards } from "../../schemas/cards";
import { folderItems, folders } from "../../schemas/folders";

describe("FoldersDB", () => {
  const fx = new TestFixtures();
  let userId: number, otherId: number, a: number, b: number, c: number, entry: number, rarityId: number;

  beforeAll(async () => {
    userId = (await fx.user({ displayName: "Test Pasta" })).id;
    otherId = (await fx.user({ displayName: "Test Pasta Other" })).id;
    const card = async (name: string) => (await fx.card({ name: `Test Pasta ${name} ${Bun.randomUUIDv7()}` })).id;
    [a, b, c] = [await card('a'), await card('b'), await card('c')];
    rarityId = (await db.select().from(cards).where(eq(cards.id, a)))[0]!.rarityId;
    entry = (await fx.discotecaEntry()).id;
    fx.onCleanup(async () => { await db.delete(folders).where(inArray(folders.userId, [userId, otherId])); });
  });
  afterAll(() => fx.cleanup());

  const make = async (name: string, owner = userId, kind: 'cards' | 'discoteca' = 'cards') => {
    const made = await FoldersDB.create(owner, { name, kind });
    if (!made.ok) throw new Error(made.reason);
    return made.folder;
  };

  test("a name is taken whatever its case and accents, but only by the same player", async () => {
    const mine = await make('Coração');
    expect(await FoldersDB.create(userId, { name: 'CORACAO' })).toEqual({ ok: false, reason: 'name_taken', id: mine.id });
    expect((await FoldersDB.create(otherId, { name: 'coracao' })).ok).toBe(true);
    const second = await make('segunda');
    expect(await FoldersDB.update(userId, second.id, { name: 'coraçao' })).toEqual({ ok: false, reason: 'name_taken' });
    expect(await FoldersDB.update(userId, mine.id, { name: 'CORAÇÃO' })).toEqual({ ok: true });
  });

  test("adds in order, says what was already there, and adds nothing when an id is wrong", async () => {
    const { id } = await make('ordem');
    expect(await FoldersDB.addItems(userId, id, [b, a, b])).toEqual({ ok: true, added: [b, a] });
    expect(await FoldersDB.addItems(userId, id, [a, c])).toEqual({ ok: true, added: [c] });
    expect(await FoldersDB.addItems(userId, id, [2_147_483_647, a])).toEqual({ ok: false, reason: 'unknown', ids: [2_147_483_647] });
    expect(await FoldersDB.getItemIds(id)).toEqual([b, a, c]);
    await FoldersDB.reorder(userId, id, [c, b, a]);
    expect(await FoldersDB.getItemIds(id)).toEqual([c, b, a]);
    expect(await FoldersDB.removeItems(userId, id, [b, entry])).toEqual([b]);
    expect(await FoldersDB.getItemIds(id)).toEqual([c, a]);
  });

  test("someone else can't change it", async () => {
    const { id } = await make('minha');
    await FoldersDB.addItems(userId, id, [a, b]);
    expect(await FoldersDB.addItems(otherId, id, [c])).toEqual({ ok: false, reason: 'not_found' });
    expect(await FoldersDB.update(otherId, id, { text: 'oi' })).toEqual({ ok: false, reason: 'not_found' });
    expect(await FoldersDB.removeItems(otherId, id, [a])).toEqual([]);
    await FoldersDB.reorder(otherId, id, [b, a]);
    expect(await FoldersDB.remove(otherId, id)).toBe(false);
    expect(await FoldersDB.getItemIds(id)).toEqual([a, b]);
  });

  test("the kind only changes while it's empty, and decides what the ids mean", async () => {
    const { id } = await make('tipo');
    expect(await FoldersDB.update(userId, id, { kind: 'discoteca' })).toEqual({ ok: true });
    expect(await FoldersDB.addItems(userId, id, [entry])).toEqual({ ok: true, added: [entry] });
    expect(await FoldersDB.update(userId, id, { kind: 'cards' })).toEqual({ ok: false, reason: 'not_empty' });
    expect(await FoldersDB.update(userId, id, { kind: 'discoteca', text: 'oi' })).toEqual({ ok: true });
  });

  test("two adds at once can't go over the limit", async () => {
    const { id } = await make('cheia');
    const many = await db.insert(cards).values(Array.from({ length: MAX_FOLDER_ITEMS + 1 }, (_, i) => ({ name: `Test Pasta Many ${i}`, rarityId }))).returning({ id: cards.id });
    const ids = many.map(m => m.id);
    await FoldersDB.addItems(userId, id, ids.slice(0, MAX_FOLDER_ITEMS - 1));
    const results = await Promise.all(ids.slice(-2).map(last => FoldersDB.addItems(userId, id, [last])));
    expect(results.filter(r => r.ok)).toHaveLength(1);
    expect(results.find(r => !r.ok)).toEqual({ ok: false, reason: 'full', count: MAX_FOLDER_ITEMS });
    // full, but this one is already in it
    expect(await FoldersDB.addItems(userId, id, [ids[0]!])).toEqual({ ok: true, added: [] });
    // a card that is deleted leaves the pasta
    await db.delete(cards).where(inArray(cards.id, ids));
    expect(await FoldersDB.getItemIds(id)).toEqual([]);
  });

  test("two creations at once can't go over the limit", async () => {
    const owner = (await fx.user({ displayName: "Test Pasta Limit" })).id;
    fx.onCleanup(async () => { await db.delete(folders).where(eq(folders.userId, owner)); });
    await db.insert(folders).values(Array.from({ length: MAX_FOLDERS - 1 }, (_, i) => ({ userId: owner, name: `p${i}` })));
    const results = await Promise.all(['x', 'y'].map(name => FoldersDB.create(owner, { name })));
    expect(results.filter(r => r.ok)).toHaveLength(1);
    expect(results.find(r => !r.ok)).toEqual({ ok: false, reason: 'limit' });
  });

  test("the list has counts and the first pictures", async () => {
    const owner = (await fx.user({ displayName: "Test Pasta List" })).id;
    fx.onCleanup(async () => { await db.delete(folders).where(eq(folders.userId, owner)); });
    await make('vazia', owner);
    const full = await make('com cards', owner);
    await db.update(cards).set({ imageUrl: 'https://x/a.webp' }).where(eq(cards.id, a));
    await FoldersDB.addItems(owner, full.id, [b, a]);
    const list = await FoldersDB.list(owner);
    expect(list.map(f => [f.name, f.count, f.covers])).toEqual([['vazia', 0, []], ['com cards', 2, ['https://x/a.webp']]]);
  });

  test("merging two cards keeps one of them, in its place", async () => {
    const card = async () => (await fx.card({ name: `Test Pasta Merge ${Bun.randomUUIDv7()}` })).id;
    const [source, target] = [await card(), await card()];
    const both = await make('os dois');
    const one = await make('so um');
    await FoldersDB.addItems(userId, both.id, [source, a, target]);
    await FoldersDB.addItems(userId, one.id, [source, a]);
    await CardsDB.mergeCards(source, target);
    expect(await FoldersDB.getItemIds(both.id)).toEqual([a, target]);
    expect(await FoldersDB.getItemIds(one.id)).toEqual([target, a]);
    expect(await db.select().from(folderItems).where(eq(folderItems.cardId, source))).toEqual([]);
  });

  test("merging two accounts keeps every pasta, renaming one that clashes", async () => {
    const main = (await fx.user({ displayName: "Test Pasta Main" })).id;
    const second = (await fx.user({ displayName: "Test Pasta Second", platform: 'discord' })).id;
    fx.onCleanup(async () => {
      await db.delete(folders).where(eq(folders.userId, main));
      await db.delete(auditLogs).where(eq(auditLogs.actorUserId, main));
    });
    await make('Favoritos', main);
    const clash = await make('favoritos', second);
    await make('outra', second);
    await UsersDB.mergeUsers(main, second);
    expect((await FoldersDB.list(main)).map(f => f.name)).toEqual(['Favoritos', `favoritos (${clash.id})`, 'outra']);
  });

  test("names that would be read as something else are refused", () => {
    expect(folderNameProblem('Teste de numero 2')).toBeUndefined();
    expect(folderNameProblem('adicionados')).toBeUndefined();
    expect(['', 'x'.repeat(41)].map(folderNameProblem)).toEqual(['length', 'length']);
    expect(['123', '12 34', 'add', 'Apagar tudo'].map(folderNameProblem)).toEqual(['reserved', 'reserved', 'reserved', 'reserved']);
  });
});
