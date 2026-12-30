import { test, expect, describe, beforeAll, afterAll } from "bun:test";
import { sentMessages, bootstrapCommandeerWorkers, fakeCtx, TestFixtures, anyRarityId, lastReply } from "@girae/tests";
import { DiscotecaDB } from "@girae/database/discoteca";
import { CardsDB } from "@girae/database/cards";
import { db } from "@girae/database/index";
import { discotecaEntries, userDiscoteca } from "@girae/database/schemas/discoteca";
import { and, eq } from "drizzle-orm";
import DiscoCommand, { resolveEntryMedia } from "../../commands/discoteca/disco";

describe("/disco", () => {
  const fx = new TestFixtures();
  let userPlatformId: string;
  let userId: number;

  beforeAll(async () => {
    await bootstrapCommandeerWorkers();
    userPlatformId = `test-disco-user-${Date.now()}`;
    userId = (await fx.user({ displayName: "Test Disco User", platform: 'telegram', platformId: userPlatformId })).id;
  });

  afterAll(() => fx.cleanup());

  test("no argument, nothing owned yet: empty-state message", async () => {
    const ctx = fakeCtx({ name: 'disco', authorId: userPlatformId, args: [], platform: 'telegram' });
    await DiscoCommand.execute(ctx, { query: undefined });
    const last = await lastReply(sentMessages);
    expect(last.text ?? last.caption).toContain('Você ainda não girou nada da Discoteca');
  });

  test("no argument, something owned: lists artists including a 0-owned one", async () => {
    const ownedName = `Test Disco Owned Artist ${Date.now()}`;
    const unownedName = `Test Disco Unowned Artist ${Date.now()}`;
    const artistOwnedId = (await fx.discotecaArtist({ name: ownedName })).id;
    const artistUnownedId = (await fx.discotecaArtist({ name: unownedName })).id;
    const ownedEntryId = (await fx.discotecaEntry({ artistId: artistOwnedId })).id;
    await fx.discotecaEntry({ artistId: artistUnownedId });
    await DiscotecaDB.addUserDiscoteca(userId, ownedEntryId);
    fx.onCleanup(async () => { await db.delete(userDiscoteca).where(and(eq(userDiscoteca.userId, userId), eq(userDiscoteca.entryId, ownedEntryId))); });

    // page boundaries shift with whatever else is in the db, so read every page instead of guessing which one the fresh artists land on
    const first = await DiscoCommand.discoPage(String(userId), 0, 'x', 'telegram');
    const pages = [first?.content ?? ''];
    for (let p = 1; p < (first?.totalPages ?? 1); p++) pages.push((await DiscoCommand.discoPage(String(userId), p, 'x', 'telegram'))?.content ?? '');
    const content = pages.join('\n');

    expect(content).toContain(`🎧 **${ownedName}** (1/1)`);
    expect(content).toContain(`🎧 **${unownedName}** (0/1)`);
  });

  test("numeric arg resolves via the linked card id, sends the artist's banner", async () => {
    const artist = await fx.discotecaArtist({ name: "Test Disco Card Artist" });
    const cardId = (await fx.card({ name: `Test Disco Card ${Date.now()}` })).id;
    await DiscotecaDB.setArtistCard(artist.id, cardId);
    await DiscotecaDB.setArtistImage(artist.id, "https://example.com/artist-banner.jpg");
    await fx.discotecaEntry({ name: "Test Disco Album", artistId: artist.id, type: 'album', rarityId: await anyRarityId() });

    sentMessages.length = 0;
    const ctx = fakeCtx({ name: 'disco', authorId: userPlatformId, args: [String(cardId)], platform: 'telegram' });
    await DiscoCommand.execute(ctx, { query: String(cardId) });
    const last = await lastReply(sentMessages);
    const text = last.text ?? last.caption ?? '';
    expect(text).toContain('Test Disco Album');
    expect(last.photo).toBe("https://example.com/artist-banner.jpg");
  });

  test("a number is the title with that id, even when an artist's card has the same one", async () => {
    const other = await fx.discotecaArtist({ name: `Test Disco Card Clash ${Date.now()}` });
    const artist = await fx.discotecaArtist({ name: `Test Disco Title Artist ${Date.now()}` });
    const entry = await fx.discotecaEntry({ name: "Test Disco Title By Id", artistId: artist.id, type: 'album' });

    // the ids of cards and titles overlap, so an old card usually has this one
    if (await CardsDB.getCard(entry.id)) await DiscotecaDB.setArtistCard(other.id, entry.id);

    sentMessages.length = 0;
    await DiscoCommand.execute(fakeCtx({ name: 'disco', authorId: userPlatformId, args: [String(entry.id)], platform: 'telegram' }), { query: String(entry.id) });
    const last = await lastReply(sentMessages);
    expect(last.text ?? last.caption).toContain(`<code>${entry.id}</code>. <strong>Test Disco Title By Id</strong>`);
  });

  test("a number nothing has: says the title wasn't found", async () => {
    sentMessages.length = 0;
    await DiscoCommand.execute(fakeCtx({ name: 'disco', authorId: userPlatformId, args: ['2147483000'], platform: 'telegram' }), { query: '2147483000' });
    const last = await lastReply(sentMessages);
    expect(last.text ?? last.caption).toContain('com esse ID');
  });

  test("an exact name wins over the artists that contain it, and the list of options has no ids", async () => {
    const name = `Tdx${Date.now()}`;
    await fx.discotecaArtist({ name });
    await fx.discotecaArtist({ name: `${name} Longer` });
    await fx.discotecaArtist({ name: `${name} Other` });

    sentMessages.length = 0;
    await DiscoCommand.execute(fakeCtx({ name: 'disco', authorId: userPlatformId, args: [name], platform: 'telegram' }), { query: name.toLowerCase() });
    let last = await lastReply(sentMessages);
    expect(last.text ?? last.caption).toContain(`🎧 <strong>${name}</strong>\n🎲`);

    sentMessages.length = 0;
    await DiscoCommand.execute(fakeCtx({ name: 'disco', authorId: userPlatformId, args: [`${name} `], platform: 'telegram' }), { query: name.slice(0, -1) });
    last = await lastReply(sentMessages);
    expect(last.text ?? last.caption).toContain(`🎧 <strong>${name} Longer</strong>`);
    expect(last.text ?? last.caption).toContain('Use o nome completo');
  });

  test("fuzzy name search resolves a unique match", async () => {
    await fx.discotecaArtist({ name: "Test Disco Fuzzy Unique Artist" });

    sentMessages.length = 0;
    const ctx = fakeCtx({ name: 'disco', authorId: userPlatformId, args: ['Fuzzy Unique'], platform: 'telegram' });
    await DiscoCommand.execute(ctx, { query: 'Fuzzy Unique' });
    const last = await lastReply(sentMessages);
    const text = last.text ?? last.caption ?? '';
    expect(text).toContain('Test Disco Fuzzy Unique Artist');
  });

  test("resolveEntryMedia: single with a preview, Telegram - sends audio", async () => {
    const artistId = (await fx.discotecaArtist()).id;
    const entryRow = await DiscotecaDB.createEntry({
      name: `Test Media Single ${Date.now()}`, artistId, appleMusicId: `test-media-single-${Date.now()}`, type: 'single',
      rarityId: await anyRarityId(),
      previewUrl: "file://scratch/preview.m4a",
      artworkUrl: "https://example.com/track-art.jpg",
    });
    fx.onCleanup(async () => { await db.delete(discotecaEntries).where(eq(discotecaEntries.id, entryRow!.id)); });
    const entry = (await DiscotecaDB.getEntryWithDetails(entryRow!.id))!;

    const media = await resolveEntryMedia('telegram', entry);
    expect(media.kind).toBe('audio');
    expect((media as any).audioUrl).toBe("file://scratch/preview.m4a");
  });

  test("resolveEntryMedia: single with a preview, Discord - falls back to its own artwork, never audio", async () => {
    const artistId = (await fx.discotecaArtist()).id;
    const entryRow = await DiscotecaDB.createEntry({
      name: `Test Media Discord Single ${Date.now()}`, artistId, appleMusicId: `test-media-discord-${Date.now()}`, type: 'single',
      rarityId: await anyRarityId(),
      previewUrl: "file://scratch/preview.m4a",
      artworkUrl: "https://example.com/track-art.jpg",
    });
    fx.onCleanup(async () => { await db.delete(discotecaEntries).where(eq(discotecaEntries.id, entryRow!.id)); });
    const entry = (await DiscotecaDB.getEntryWithDetails(entryRow!.id))!;

    const media = await resolveEntryMedia('discord', entry);
    expect(media.kind).toBe('photo');
    expect((media as any).photoUrl).toBe("https://example.com/track-art.jpg");
  });

  test("resolveEntryMedia: single linked to a catalogued album, no preview - uses the album's artwork, not its own", async () => {
    const artistId = (await fx.discotecaArtist({ name: `Test Media AlbumArt Artist ${Date.now()}` })).id;
    const albumRow = await DiscotecaDB.createEntry({
      name: `Test Media AlbumArt Album ${Date.now()}`, artistId, appleMusicId: `test-media-albumart-album-${Date.now()}`, type: 'album',
      rarityId: await anyRarityId(),
      artworkUrl: "https://example.com/album-art.jpg",
      animatedArtworkUrl: "https://example.com/album-animated.mp4",
    });
    const singleRow = await DiscotecaDB.createEntry({
      name: `Test Media AlbumArt Single ${Date.now()}`, artistId, appleMusicId: `test-media-albumart-single-${Date.now()}`, type: 'single',
      rarityId: await anyRarityId(),
      artworkUrl: "https://example.com/track-art.jpg",
      albumId: albumRow!.id,
    });
    fx.onCleanup(async () => {
      await db.delete(discotecaEntries).where(eq(discotecaEntries.id, singleRow!.id));
      await db.delete(discotecaEntries).where(eq(discotecaEntries.id, albumRow!.id));
    });
    const entry = (await DiscotecaDB.getEntryWithDetails(singleRow!.id))!;

    const media = await resolveEntryMedia('discord', entry);
    expect(media.kind).toBe('photo');
    expect((media as any).photoUrl).toBe("https://example.com/album-art.jpg");
  });

  test("resolveEntryMedia: album - static artwork on Discord, animated on Telegram", async () => {
    const artistId = (await fx.discotecaArtist()).id;
    const albumRow = await DiscotecaDB.createEntry({
      name: `Test Media Album ${Date.now()}`, artistId, appleMusicId: `test-media-album-${Date.now()}`, type: 'album',
      rarityId: await anyRarityId(),
      artworkUrl: "https://example.com/album-art.jpg",
      animatedArtworkUrl: "https://example.com/album-animated.mp4",
    });
    fx.onCleanup(async () => { await db.delete(discotecaEntries).where(eq(discotecaEntries.id, albumRow!.id)); });
    const entry = (await DiscotecaDB.getEntryWithDetails(albumRow!.id))!;

    const discordMedia = await resolveEntryMedia('discord', entry);
    expect((discordMedia as any).photoUrl).toBe("https://example.com/album-animated.mp4");
    const telegramMedia = await resolveEntryMedia('telegram', entry);
    expect((telegramMedia as any).photoUrl).toBe("https://example.com/album-animated.mp4");
  });
});
