import { test, expect, describe, beforeAll, afterAll, beforeEach } from "bun:test";
import { bootstrapCommandeerWorkers, fakeCtx, sentMessages, TestFixtures, waitFor } from "@girae/tests";
import { eq } from "drizzle-orm";
import { db } from "@girae/database/index";
import { cardCustomizationSubmissions } from "@girae/database/schemas/cards";
import { userDiscoteca } from "@girae/database/schemas/discoteca";
import { DiscotecaDB } from "@girae/database/discoteca";
import { CardsDB } from "@girae/database/cards";
import { auditLogs } from "@girae/database/schemas/audit";
import { pickProfileMusic } from "@girae/common/profileMusic";
import UploadCommand from "../../commands/cards/upload";
import { STAFF_GROUP_CHAT_ID } from "../../services/guards";
import { executeCommand } from "../../services/commands";
import { emitDiscoNew } from "../../loaders/hooks";

describe("cativeiro commands of the discoteca", () => {
  const fx = new TestFixtures();
  const authorId = `test-disco-cativeiro-${Bun.randomUUIDv7()}`;
  let userId: number, albumId: number, singleId: number;

  beforeAll(async () => {
    await bootstrapCommandeerWorkers();
    userId = (await fx.user({ displayName: "Test Disco Cativeiro", platform: 'telegram', platformId: authorId })).id;
    const rarityId = (await fx.rarity({ name: `Test Disco Cativeiro ${Date.now()}`, cativeiroThreshold: 5 })).id;
    albumId = (await fx.discotecaEntry({ type: 'album', rarityId, name: 'Zzyx Album' })).id;
    singleId = (await fx.discotecaEntry({ type: 'single', rarityId, name: 'Zzyx Single' })).id;
    fx.onCleanup(async () => { await wipe(); await db.delete(auditLogs).where(eq(auditLogs.actorUserId, userId)); });
  });
  afterAll(() => fx.cleanup());

  async function wipe() {
    await db.delete(cardCustomizationSubmissions).where(eq(cardCustomizationSubmissions.userId, userId));
    await db.delete(userDiscoteca).where(eq(userDiscoteca.userId, userId));
  }
  const own = (count: number) => db.transaction(client => DiscotecaDB.grantWithClient(client, userId, [{ entryId: albumId, count }, { entryId: singleId, count }]));
  beforeEach(async () => { await wipe(); await own(5); });

  async function run(name: string, args: string[], extra: Record<string, unknown> = {}): Promise<string> {
    const start = sentMessages.length;
    await executeCommand(fakeCtx({ name, authorId, args, platform: 'telegram', ...extra }));
    await waitFor(() => sentMessages.length > start);
    const message = sentMessages.at(-1)!;
    return message.text ?? message.caption ?? '';
  }

  test("/cativeirosdisco lists both, and says so when there are none", async () => {
    const text = await run('cativeirosdisco', []);
    expect(text).toContain('Zzyx Album');
    expect(text).toContain('Zzyx Single');
    await wipe();
    expect(await run('cativeirosdisco', [])).toContain('nenhum álbum ou single');
  });

  test("asks the generator for whole covers", async () => {
    const previous = { url: process.env.DITTO_URL, key: process.env.DITTO_API_KEY };
    let asked: any;
    const generator = Bun.serve({ port: 0, fetch: async req => { asked = await req.json(); return Response.json({ url: 'https://example.com/list.jpg' }); } });
    Object.assign(process.env, { DITTO_URL: `http://localhost:${generator.port}`, DITTO_API_KEY: 'test' });
    try {
      await db.update(userDiscoteca).set({ customMediaUrl: 'https://example.com/a.jpg', customMediaType: 'photo' }).where(eq(userDiscoteca.userId, userId));
      await run('cativeirosdisco', []);
      expect(asked.data.map((c: any) => c.square)).toEqual([true, true]);
    } finally {
      Object.assign(process.env, { DITTO_URL: previous.url ?? '', DITTO_API_KEY: previous.key ?? '' });
      generator.stop(true);
    }
  });

  test("/emojidisco works on a single, shows in the list, and remover undoes it", async () => {
    await run('emojidisco', [String(singleId), '🎸']);
    expect((await DiscotecaDB.getUserDiscoteca(userId, singleId))!.customEmoji).toBe('🎸');
    expect(await run('cativeirosdisco', [])).toContain('🎸');
    expect(await run('singles', [String(singleId)])).toContain('🎸');
    await run('emojidisco', ['remover', String(singleId)]);
    expect((await DiscotecaDB.getUserDiscoteca(userId, singleId))!.customEmoji).toBeNull();
  });

  test("without enough copies it points to /cativeirosdisco", async () => {
    await DiscotecaDB.sellUserDiscoteca(userId, [albumId]);
    expect(await run('emojidisco', [String(albumId), '🎸'])).toContain('/cativeirosdisco');
  });

  test("/uploaddisco refuses a single and points to the emoji", async () => {
    expect(await run('uploaddisco', [String(singleId)], { photoUrl: 'https://example.com/x.jpg' })).toContain('/emojidisco');
  });

  test("/uploaddisco on an album with no media asks for it", async () => {
    expect(await run('uploaddisco', [String(albumId)])).toContain('Não encontrei nenhum vídeo ou foto');
  });

  test("while a photo waits for review, another upload says so instead of being dropped", async () => {
    const submitter = { platform: 'telegram', platformId: authorId, name: 'Test', chatId: authorId };
    await CardsDB.createCativeiroSubmission(userId, { entryId: albumId }, 'https://example.com/ok.jpg', 'photo', submitter);
    expect(await run('uploaddisco', [String(albumId)], { photoUrl: 'https://example.com/x.jpg' })).toContain('/clear');
  });

  test("an album shows the approved picture instead of its cover", async () => {
    await db.update(userDiscoteca).set({ customMediaUrl: 'https://example.com/custom.jpg', customMediaType: 'photo' }).where(eq(userDiscoteca.userId, userId));
    await run('albuns', [String(albumId)]);
    expect(JSON.stringify(sentMessages.at(-1))).toContain('https://example.com/custom.jpg');
  });

  test("staff approve an album's photo with the buttons cards use, and the player hears about the album", async () => {
    const submitter = { platform: 'telegram', platformId: authorId, name: 'Test', chatId: authorId };
    const { submission } = await CardsDB.createCativeiroSubmission(userId, { entryId: albumId }, 'https://example.com/ok.jpg', 'photo', submitter);
    const start = sentMessages.length;
    expect(await UploadCommand.cativeiroApprove(String(submission!.id), authorId, 'telegram', STAFF_GROUP_CHAT_ID)).toContain('Aprovado');
    const texts = () => sentMessages.slice(start).map(m => String(m.caption ?? m.text));
    await waitFor(() => texts().some(text => text.includes('aprovou a personalização do seu álbum')));
    expect(texts().some(text => text.includes('para o álbum'))).toBe(true);
    expect((await DiscotecaDB.getUserDiscoteca(userId, albumId))!.customMediaUrl).toBe('https://example.com/ok.jpg');
  });

  test("the profile shows the approved photo of the favorite album, but not a video", async () => {
    const favorites = { userId, favoriteDiscotecaAlbumId: albumId, favoriteDiscotecaSingleId: null, replaceStickerWithCover: false };
    const setMedia = (customMediaUrl: string, customMediaType: 'photo' | 'video') => db.update(userDiscoteca).set({ customMediaUrl, customMediaType }).where(eq(userDiscoteca.userId, userId));
    await setMedia('https://example.com/custom.jpg', 'photo');
    expect((await pickProfileMusic(favorites))!.music.coverURL).toBe('https://example.com/custom.jpg');
    await setMedia('https://example.com/custom.mp4', 'video');
    expect((await pickProfileMusic(favorites))!.music.coverURL).toBeUndefined();
  });

  test("reaching the limit sends one private message", async () => {
    const event = [userId, authorId, 'Test', 'telegram'] as const;
    const notices = () => sentMessages.filter(m => /já pode personalizar esse álbum/.test(String(m.text))).length;
    const before = notices();
    await emitDiscoNew(...event, [{ entryId: albumId, previousCount: 3, newCount: 4 }, { entryId: albumId, previousCount: 5, newCount: 6 }]);
    expect(notices()).toBe(before);
    await emitDiscoNew(...event, [{ entryId: albumId, previousCount: 4, newCount: 5 }]);
    await waitFor(() => notices() === before + 1);
    await emitDiscoNew(...event, [{ entryId: singleId, previousCount: 4, newCount: 5 }]);
    await waitFor(() => sentMessages.some(m => /já pode personalizar com/.test(String(m.text))));
    expect(notices()).toBe(before + 1);
  });
});
