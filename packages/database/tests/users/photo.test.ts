import { test, expect, describe, afterAll } from "bun:test";
import { TestFixtures } from "@girae/tests";
import { PHOTO } from "../../constants";
import { UsersDB } from "../../users";

describe("photos uploaded on the site", () => {
  const fx = new TestFixtures();
  afterAll(() => fx.cleanup());

  test("many at once don't get past the daily limit", async () => {
    const { id } = await fx.user({ displayName: "Test Photo Limit" });
    const claims = await Promise.all(Array.from({ length: PHOTO.perDay + 4 }, () => UsersDB.claimPhotoChange(id)));
    expect(claims.filter(Boolean)).toHaveLength(PHOTO.perDay);
  });

  test("telegram and discord don't replace it, and bring theirs again after it's removed", async () => {
    const platformId = `test-photo-${Bun.randomUUIDv7()}`;
    const { id } = await fx.user({ displayName: "Test Photo", platform: "discord", platformId });
    const shown = async () => (await UsersDB.getUserById(id))!.avatarUrl;
    const fromDiscord = (url: string) => UsersDB.touchUsername("discord", platformId, undefined, "Test Photo", url);

    await fromDiscord("https://x.test/theirs");
    expect(await shown()).toBe("https://x.test/theirs");
    // theirs isn't a file to delete
    expect(await UsersDB.setPhoto(id, "https://x.test/one")).toBeNull();
    expect(await UsersDB.setPhoto(id, "https://x.test/two")).toBe("https://x.test/one");
    await fromDiscord("https://x.test/new");
    expect(await UsersDB.updateAvatar(id, "https://x.test/new")).toBeUndefined();
    expect(await shown()).toBe("https://x.test/two");

    expect(await UsersDB.setPhoto(id, null)).toBe("https://x.test/two");
    expect(await shown()).toBe("");
    expect(await UsersDB.setPhoto(id, null)).toBeNull();
    await fromDiscord("https://x.test/new");
    expect(await shown()).toBe("https://x.test/new");
  });
});
