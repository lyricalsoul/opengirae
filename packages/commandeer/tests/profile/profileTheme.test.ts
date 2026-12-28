import { test, expect, describe, beforeAll, beforeEach, afterAll } from "bun:test";
import { mockAppleMusic, designId, fakeCtx, TestFixtures } from "@girae/tests";
import { eq } from "drizzle-orm";
import { db } from "@girae/database/index";
import { discotecaEntries } from "@girae/database/schemas/discoteca";
import { UsersDB } from "@girae/database/users";
import { DiscotecaDB } from "@girae/database/discoteca";
import { previewItem, renderProfile } from "@girae/common/ditto";
import { prepareProfileCover } from "../../services/discoteca/profileMusic";
import ProfileCommand from "../../commands/users/profile";

mockAppleMusic();

describe("the flip 3d profile", () => {
  const fx = new TestFixtures();
  const ids = { telegram: `test-theme-tg-${Bun.randomUUIDv7()}`, discord: `test-theme-dc-${Bun.randomUUIDv7()}` };
  const requests: any[] = [];
  const failing = new Set<string>();
  let generator: ReturnType<typeof Bun.serve>;
  const previous = { url: process.env.DITTO_URL, key: process.env.DITTO_API_KEY };
  let userIds: number[], edgy: number;

  const wear = (data: Parameters<typeof UsersDB.updateUserProfile>[1]) => Promise.all(userIds.map(id => UsersDB.updateUserProfile(id, data)));
  const profile = (platform: 'telegram' | 'discord') => ProfileCommand.execute(fakeCtx({ name: 'perfil', authorId: ids[platform], platform }), {});

  beforeAll(async () => {
    await import("@girae/answerer/index");
    generator = Bun.serve({
      port: 0,
      async fetch(req) {
        const body: any = await req.json();
        requests.push(body);
        if (failing.has(body.theme)) return new Response('{"error":true,"message":"Invalid theme"}', { status: 400 });
        return Response.json({ url: "https://generator.example.com/results/result.jpg" });
      },
    });
    process.env.DITTO_URL = `http://localhost:${generator.port}`;
    process.env.DITTO_API_KEY = "test";
    edgy = await designId('flip3d_profile');
    userIds = [
      (await fx.user({ displayName: "Test Theme", platform: 'telegram', platformId: ids.telegram })).id,
      (await fx.user({ displayName: "Test Theme", platform: 'discord', platformId: ids.discord })).id,
    ];
  });

  beforeEach(async () => {
    failing.clear();
    await wear({ equipedProfileId: edgy, profileBackgroundColor: '#FFB9DC' });
    requests.length = 0;
  });

  afterAll(async () => {
    process.env.DITTO_URL = previous.url;
    process.env.DITTO_API_KEY = previous.key;
    generator.stop(true);
    await fx.cleanup();
  });

  test("/profile asks for it, and it may move", async () => {
    await profile('telegram');
    expect(requests).toHaveLength(1);
    expect(requests[0]).toMatchObject({ theme: 'flip3d_profile', data: { backgroundColor: '#FFB9DC', position: 1 } });
    expect(requests[0].still).toBeUndefined();
    expect(requests[0].data.theme).toBeUndefined();
  });

  test("discord gets a picture", async () => {
    await profile('discord');
    expect(requests[0]).toMatchObject({ theme: 'flip3d_profile', still: true });
  });

  test("a minimalist design is asked for by its name, and the store previews one nobody wears yet", async () => {
    await wear({ equipedProfileId: await designId('letreiro_profile') });
    await profile('telegram');
    expect(requests.at(-1).theme).toBe('letreiro_profile');
    await previewItem('telegram', ids.telegram, await designId('indice_profile'));
    expect(requests.at(-1)).toMatchObject({ theme: 'indice_profile', overlays: ['preview'] });
    await renderProfile('telegram', ids.telegram, { designId: null });
    expect(requests.at(-1).theme).toBe('default_profile');
  });

  test("everyone else keeps the default one", async () => {
    await wear({ equipedProfileId: null, profileBackgroundColor: null });
    await profile('telegram');
    expect(requests).toHaveLength(1);
    expect(requests[0].theme).toBe('default_profile');
    expect(Object.keys(requests[0]).sort()).toEqual(['data', 'image_pack', 'theme']);
    expect(requests[0].data.backgroundColor).toBeUndefined();
  });

  test("falls back to the default one, once", async () => {
    failing.add('flip3d_profile');
    await renderProfile('telegram', ids.telegram);
    expect(requests.map(r => r.theme)).toEqual(['flip3d_profile', 'default_profile']);
    expect(requests[1].still).toBe(true);
    failing.add('default_profile');
    requests.length = 0;
    await profile('telegram');
    expect(requests.map(r => r.theme)).toEqual(['flip3d_profile', 'default_profile']);
  });

  test("a design that can't be drawn isn't previewed as another one", async () => {
    failing.add('indice_profile');
    const indice = await designId('indice_profile');
    expect(await previewItem('telegram', ids.telegram, indice)).toBeNull();
    expect(await renderProfile('telegram', ids.telegram, { designId: indice })).toBeNull();
    expect(requests.map(r => r.theme)).toEqual(['indice_profile', 'indice_profile']);
  });

  test("the app and the store preview it as a picture", async () => {
    await renderProfile('telegram', ids.telegram, { bio: "oi" });
    expect(requests.at(-1)).toMatchObject({ theme: 'flip3d_profile', still: true });
    const item = await fx.storeItem({ title: `Test Theme ${Bun.randomUUIDv7()}`, type: 'background' });
    await previewItem('telegram', ids.telegram, item.id);
    expect(requests.at(-1)).toMatchObject({ theme: 'flip3d_profile', overlays: ['preview'] });
  });

  test("no moving cover is prepared, because it shows none", async () => {
    const artist = await fx.discotecaArtist();
    const album = await fx.discotecaEntry({ artistId: artist.id, type: 'album' });
    await db.update(discotecaEntries).set({ animatedArtworkUrl: "https://cdn.example.com/moving.mp4" }).where(eq(discotecaEntries.id, album.id));
    await wear({ favoriteDiscotecaAlbumId: album.id });
    try {
      await prepareProfileCover('telegram', ids.telegram);
      expect(requests).toHaveLength(0);
      await wear({ equipedProfileId: null });
      await prepareProfileCover('telegram', ids.telegram);
      expect(requests).toHaveLength(1);
    } finally {
      await wear({ favoriteDiscotecaAlbumId: null });
    }
  });
});
