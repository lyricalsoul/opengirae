import { test, expect, describe, beforeAll, afterAll, beforeEach } from "bun:test";
import { TestFixtures } from "@girae/tests";
import { and, eq } from "drizzle-orm";
import { db } from "../../index";
import { CardsDB } from "../../cards";
import { DiscotecaDB } from "../../discoteca";
import { UsersDB } from "../../users";
import { cardCustomizationSubmissions } from "../../schemas/cards";
import { userDiscoteca } from "../../schemas/discoteca";

const submitter = { platform: 'telegram', platformId: '1', name: 'Test', chatId: '1' };

describe("cativeiro of the discoteca", () => {
  const fx = new TestFixtures();
  let userId: number, otherId: number, albumId: number;

  beforeAll(async () => {
    userId = (await fx.user({ displayName: "Test Disco Cativeiro" })).id;
    otherId = (await fx.user({ displayName: "Test Disco Cativeiro Other" })).id;
    const rarityId = (await fx.rarity({ name: `Test Disco Cativeiro ${Date.now()}`, cativeiroThreshold: 5 })).id;
    albumId = (await fx.discotecaEntry({ type: 'album', rarityId })).id;
    fx.onCleanup(wipe);
  });
  afterAll(() => fx.cleanup());

  async function wipe() {
    for (const id of [userId, otherId]) {
      await db.delete(cardCustomizationSubmissions).where(eq(cardCustomizationSubmissions.userId, id));
      await db.delete(userDiscoteca).where(eq(userDiscoteca.userId, id));
    }
  }
  const give = (count: number, to = userId) => db.transaction(client => DiscotecaDB.grantWithClient(client, to, [{ entryId: albumId, count }]));
  const mine = (id = userId) => DiscotecaDB.getUserDiscoteca(id, albumId);
  const submit = (id = userId) => CardsDB.createCativeiroSubmission(id, { entryId: albumId }, 'https://example.com/a.jpg', 'photo', submitter);
  beforeEach(wipe);

  test("the emoji needs enough copies, and can be removed", async () => {
    await give(4);
    expect((await DiscotecaDB.setCustomEmoji(userId, albumId, '🎸')).ok).toBe(false);
    await give(1);
    expect((await DiscotecaDB.setCustomEmoji(userId, albumId, '🎸')).ok).toBe(true);
    expect((await mine())!.customEmoji).toBe('🎸');
    expect((await DiscotecaDB.clearCustomEmoji(userId, albumId)).ok).toBe(true);
    expect((await mine())!.customEmoji).toBeNull();
  });

  test("falling under the limit clears it, staying at the limit doesn't", async () => {
    await give(7);
    await DiscotecaDB.setCustomEmoji(userId, albumId, '🎸');
    await DiscotecaDB.executeDonation(userId, [{ entryId: albumId, count: 2 }], otherId);
    expect((await mine())!.customEmoji).toBe('🎸');
    await DiscotecaDB.sellUserDiscoteca(userId, [albumId]);
    expect(await mine()).toMatchObject({ count: 4, customEmoji: null, customMediaUrl: null, customMediaType: null });
  });

  test("an approved photo goes on the album, and only one can wait at a time", async () => {
    await give(5);
    const first = await submit();
    expect(first.ok).toBe(true);
    expect(await submit()).toMatchObject({ ok: false, reason: 'already_pending' });
    expect((await CardsDB.approveCativeiroSubmission(first.submission!.id)).ok).toBe(true);
    expect(await mine()).toMatchObject({ customMediaUrl: 'https://example.com/a.jpg', customMediaType: 'photo' });
    expect((await submit()).ok).toBe(true);
  });

  test("copies lost while the photo waits block the approval", async () => {
    await give(5);
    const { submission } = await submit();
    await DiscotecaDB.sellUserDiscoteca(userId, [albumId]);
    expect(await CardsDB.approveCativeiroSubmission(submission!.id)).toMatchObject({ ok: false, reason: 'not_eligible' });
    expect((await mine())!.customMediaUrl).toBeNull();
  });

  test("a submission is for a card or for an entry, never both or neither", async () => {
    const values = { userId, mediaUrl: 'x', mediaType: 'photo' as const, submitterPlatform: 'telegram', submitterPlatformId: '1', submitterName: 'x', submitterChatId: '1' };
    let failed = false;
    try { await db.insert(cardCustomizationSubmissions).values(values) } catch { failed = true }
    expect(failed).toBe(true);
  });

  test("lists what can be customized, with its artist", async () => {
    await give(5);
    const { rows, total } = await DiscotecaDB.getCativeiroEligibleEntries(userId);
    expect(total).toBe(1);
    expect(rows[0]).toMatchObject({ id: albumId, ownedCount: 5, type: 'album' });
    expect(rows[0]!.artistName).toBeTruthy();
  });

  test("lists only what has a photo, a video, or no customization at all", async () => {
    await give(5);
    expect((await DiscotecaDB.getCativeiroEligibleEntries(userId, { filter: 'none' })).rows).toHaveLength(1);
    await CardsDB.approveCativeiroSubmission((await submit()).submission!.id);
    const { rows, total, counts } = await DiscotecaDB.getCativeiroEligibleEntries(userId, { filter: 'photo' });
    expect({ ids: rows.map(r => r.id), total, counts }).toEqual({ ids: [albumId], total: 1, counts: { video: 0, photo: 1, none: 0 } });
    expect((await DiscotecaDB.getCativeiroEligibleEntries(userId, { filter: 'none' })).rows).toHaveLength(0);
  });

  test("a merge keeps the customization of either account and one waiting photo", async () => {
    const secondary = (await fx.user({ displayName: "Test Disco Cativeiro Merge" })).id;
    await give(5); await give(5, secondary);
    await DiscotecaDB.setCustomEmoji(secondary, albumId, '🎸');
    await submit(); await submit(secondary);
    await UsersDB.mergeUsers(userId, secondary);
    expect(await mine()).toMatchObject({ count: 10, customEmoji: '🎸' });
    expect(await db.select().from(cardCustomizationSubmissions).where(and(eq(cardCustomizationSubmissions.userId, userId), eq(cardCustomizationSubmissions.status, 'pending')))).toHaveLength(1);
  });
});
