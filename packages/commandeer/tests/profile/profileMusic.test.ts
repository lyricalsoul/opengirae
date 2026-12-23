import { test, expect, describe, beforeAll, beforeEach, afterAll } from "bun:test";
import { sentMessages, mockAppleMusic, fakeCtx, lastReply, waitFor, TestFixtures, anyRarityId } from "@girae/tests";
import { DiscotecaDB } from "@girae/database/discoteca";
import { UsersDB } from "@girae/database/users";
import { db } from "@girae/database/index";
import { discotecaEntries, userDiscoteca } from "@girae/database/schemas/discoteca";
import { userProfiles } from "@girae/database/schemas/users";
import { eq, inArray } from "drizzle-orm";
import { renderProfile } from "@girae/common/ditto";
import { getPreviewUrl } from "@girae/services/apple-music/preview";
import { buildProfileMusic } from "../../services/discoteca/profileMusic";
import ProfileCommand from "../../commands/users/profile";
import FavAlbumCommand from "../../commands/discoteca/favalbum";

const apple = mockAppleMusic();
const PREVIEW = "https://audio.example.com/preview.m4a";

describe("music on the profile", () => {
  const fx = new TestFixtures();
  const authorId = `test-profile-music-${Bun.randomUUIDv7()}`;
  const requests: any[] = [];
  let generated = "result.jpg";
  let generator: ReturnType<typeof Bun.serve>;
  const previous = { url: process.env.DITTO_URL, key: process.env.DITTO_API_KEY };
  let userId: number, album: number, stillAlbum: number, ownSong: number, otherSong: number;

  const entry = async (name: string, data: object) => {
    const row = await DiscotecaDB.createEntry({
      name, artistId, appleMusicId: `test-pm-${Bun.randomUUIDv7()}`, rarityId: await anyRarityId(), type: 'album',
      artworkUrl: `https://cdn.example.com/${name}.jpg`, ...data,
    } as any);
    return row!.id;
  };
  let artistId: number;

  const music = async (favorites: { album?: number, song?: number }, replace = false, platform: 'telegram' | 'discord' = 'telegram') => {
    await UsersDB.updateUserProfile(userId, {
      favoriteDiscotecaAlbumId: favorites.album ?? null, favoriteDiscotecaSingleId: favorites.song ?? null, replaceStickerWithCover: replace,
    });
    const [profile] = await db.select().from(userProfiles).where(eq(userProfiles.userId, userId));
    return buildProfileMusic(profile!, platform);
  };

  beforeAll(async () => {
    await import("@girae/answerer/index");
    generator = Bun.serve({
      port: 0,
      async fetch(req) {
        requests.push(await req.json());
        return Response.json({ url: `https://generator.example.com/results/${generated}` });
      },
    });
    process.env.DITTO_URL = `http://localhost:${generator.port}`;
    process.env.DITTO_API_KEY = "test";
    userId = (await fx.user({ displayName: "Test Profile Music", platform: 'telegram', platformId: authorId })).id;
    const artist = await fx.discotecaArtist();
    artistId = artist.id;
    album = await entry("pm-animated", { animatedArtworkUrl: "https://cdn.example.com/pm-animated.mp4" });
    stillAlbum = await entry("pm-still", {});
    ownSong = await entry("pm-own-song", { type: 'single', albumId: album });
    otherSong = await entry("pm-other-song", { type: 'single', albumId: stillAlbum });
    fx.onCleanup(async () => {
      await db.update(userProfiles).set({ favoriteDiscotecaAlbumId: null, favoriteDiscotecaSingleId: null }).where(eq(userProfiles.userId, userId));
      const ids = [ownSong, otherSong, album, stillAlbum];
      await db.delete(userDiscoteca).where(inArray(userDiscoteca.entryId, ids));
      await db.delete(discotecaEntries).where(inArray(discotecaEntries.id, ids));
    });
  });

  beforeEach(() => {
    requests.length = 0;
    generated = "result.jpg";
    apple.shouldThrow = false;
    apple.songResult = { data: [{ attributes: { previews: [{ url: PREVIEW }] } }] };
  });

  afterAll(async () => {
    process.env.DITTO_URL = previous.url;
    process.env.DITTO_API_KEY = previous.key;
    apple.songResult = { data: [] };
    generator.stop(true);
    await fx.cleanup();
  });

  test("nothing without favorites", async () => {
    expect(await music({})).toBeUndefined();
    expect(await music({}, true)).toBeUndefined();
  });

  test("mini player: the song, with the album's cover when it is from that album", async () => {
    expect(await music({ album, song: ownSong })).toMatchObject({
      title: "pm-own-song", coverURL: "https://cdn.example.com/pm-animated.jpg", animatedCoverURL: "https://cdn.example.com/pm-animated.mp4",
      audioURL: PREVIEW, replaceStickerWithCover: false, video: true,
    });
  });

  test("mini player: a song from another album keeps its own cover", async () => {
    const shown = await music({ album, song: otherSong });
    expect(shown).toMatchObject({ title: "pm-other-song", coverURL: "https://cdn.example.com/pm-other-song.jpg", audioURL: PREVIEW });
    expect(shown?.animatedCoverURL).toBeUndefined();
    expect(await music({ song: otherSong })).toMatchObject({ coverURL: "https://cdn.example.com/pm-other-song.jpg" });
  });

  test("mini player: the album alone shows its own name, silently", async () => {
    const shown = await music({ album });
    expect(shown).toMatchObject({ title: "pm-animated", animatedCoverURL: "https://cdn.example.com/pm-animated.mp4" });
    expect(shown?.artist).toBeTruthy();
    expect(shown?.audioURL).toBeUndefined();
  });

  test("cover as sticker: always the album's cover, and only a song gets a name", async () => {
    expect(await music({ album, song: otherSong }, true)).toMatchObject({
      title: "pm-other-song", coverURL: "https://cdn.example.com/pm-animated.jpg", replaceStickerWithCover: true, audioURL: PREVIEW,
    });
    expect((await music({ album }, true))?.title).toBeUndefined();
    const songOnly = await music({ song: ownSong }, true);
    expect(songOnly).toMatchObject({ title: "pm-own-song", audioURL: PREVIEW });
    expect(songOnly?.coverURL).toBeUndefined();
  });

  test("discord gets a still picture", async () => {
    const shown = await music({ album, song: ownSong }, false, 'discord');
    expect(shown).toMatchObject({ title: "pm-own-song", video: false });
    expect(shown?.audioURL).toBeUndefined();
  });

  test("the preview address is remembered, a failed lookup is not", async () => {
    const id = `test-preview-${Bun.randomUUIDv7()}`;
    apple.shouldThrow = true;
    expect(await getPreviewUrl(id)).toBeNull();
    apple.shouldThrow = false;
    expect(await getPreviewUrl(id)).toBe(PREVIEW);
    apple.shouldThrow = true;
    expect(await getPreviewUrl(id)).toBe(PREVIEW);
  });

  test("/profile sends a video with sound as a video, and a silent one as an animation", async () => {
    generated = "result.mp4";
    const ctx = () => fakeCtx({ name: 'perfil', authorId, platform: 'telegram' });
    await music({ album, song: ownSong });
    await ProfileCommand.execute(ctx(), {});
    expect(await lastReply(sentMessages)).toMatchObject({ video: "https://generator.example.com/results/result.mp4" });
    expect(requests.at(-1).data.music).toMatchObject({ title: "pm-own-song", video: true });

    await music({ album });
    await ProfileCommand.execute(ctx(), {});
    expect(await lastReply(sentMessages)).toMatchObject({ animation: "https://generator.example.com/results/result.mp4" });
  });

  test("the text names the song and the album, each only if there is one", async () => {
    const text = async (favorites: { album?: number, song?: number }) => {
      await music(favorites);
      await ProfileCommand.execute(fakeCtx({ name: 'perfil', authorId, platform: 'telegram' }), {});
      return (await lastReply(sentMessages) as any).caption as string;
    };
    const both = await text({ album, song: otherSong });
    expect(both).toContain("🎵 <strong>Tocando</strong> - <strong>pm-other-song</strong> por <strong>");
    expect(both).toContain("💿 <strong>Álbum favorito</strong> - <strong>pm-animated</strong> por <strong>");
    expect(await text({ album })).not.toContain("Tocando");
    expect(await text({ song: otherSong })).not.toContain("Álbum favorito");
    expect(await text({})).not.toMatch(/Tocando|Álbum favorito/);
  });

  test("the still fallback is sent as a photo", async () => {
    await music({ album, song: ownSong });
    await ProfileCommand.execute(fakeCtx({ name: 'perfil', authorId, platform: 'telegram' }), {});
    expect(await lastReply(sentMessages)).toMatchObject({ photo: "https://generator.example.com/results/result.jpg" });
  });

  test("previews of shop items never include music", async () => {
    await music({ album, song: ownSong }, true);
    await renderProfile('telegram', authorId, { bio: "oi" });
    expect(requests.at(-1).data.music).toBeUndefined();
  });

  test("/profile album on and off", async () => {
    const setting = () => db.select().from(userProfiles).where(eq(userProfiles.userId, userId)).then(r => r[0]!.replaceStickerWithCover);
    await music({ album });
    const ctx = fakeCtx({ name: 'perfil', authorId, platform: 'telegram' });
    await ProfileCommand.toggleAlbumCover(ctx, { enabled: true });
    expect(await setting()).toBe(true);
    expect((await lastReply(sentMessages) as any).text).toContain("no lugar do sticker");
    await ProfileCommand.toggleAlbumCover(ctx, { enabled: false });
    expect(await setting()).toBe(false);
    expect((ProfileCommand as any).subcommands['álbum']).toBeDefined();
  });

  test("/favalbum prepares the moving cover ahead of time", async () => {
    await DiscotecaDB.addUserDiscoteca(userId, album);
    await FavAlbumCommand.execute(fakeCtx({ name: 'favalbum', authorId, platform: 'telegram' }), { album: (await DiscotecaDB.getEntryWithDetails(album))! });
    await waitFor(() => requests.some(r => r.data.music?.animatedCoverURL), { label: 'the cover to be prepared' });
  });
});
