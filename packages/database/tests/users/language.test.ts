import { test, expect, describe, afterAll } from "bun:test";
import { TestFixtures } from "@girae/tests";
import { UsersDB } from "../../users";

describe("the language a player reads", () => {
  const fx = new TestFixtures();
  afterAll(() => fx.cleanup());

  test("follows the app until the player picks one, and the pick wins", async () => {
    const platformId = `test-language-${Date.now()}`;
    const { id } = await fx.user({ displayName: "Test Language", platform: "telegram", platformId });
    expect(await UsersDB.getLocale("telegram", platformId)).toBe("pt");

    await UsersDB.touchUsername("telegram", platformId, undefined, "Test Language", undefined, "en-US");
    expect(await UsersDB.getLocale("telegram", platformId)).toBe("en");

    await UsersDB.setLanguage(id, "pt");
    expect(await UsersDB.getLocale("telegram", platformId)).toBe("pt");
  });

  test("a new account starts with the language the app reports", async () => {
    const platformId = `test-language-new-${Date.now()}`;
    await fx.user({ displayName: "Test New", platform: "telegram", platformId, language: "en" });
    expect(await UsersDB.getLocale("telegram", platformId)).toBe("en");
  });

  test("someone we don't know reads portuguese", async () => {
    expect(await UsersDB.getLocale("telegram", "nobody")).toBe("pt");
  });
});
