import { test, expect, describe, beforeAll, afterAll, spyOn } from "bun:test";
import { bootstrapCommandeerWorkers, fakeCtx, TestFixtures } from "@girae/tests";
import { UsersDB } from "@girae/database/users";
import { executeCommand } from "../../services/commands";
import { findCommand } from "../../loaders/commands";

const { default: IdiomaCommand } = await import("../../commands/users/idioma");

describe("/idioma", () => {
  const fx = new TestFixtures();
  const platformId = `test-idioma-${Date.now()}`;

  beforeAll(async () => {
    await bootstrapCommandeerWorkers();
    await fx.user({ displayName: "Test Idioma", platform: "discord", platformId, language: "en-US" });
  });
  afterAll(() => fx.cleanup());

  test("answers to its names in both languages", () => {
    for (const name of ["idioma", "language", "lingua", "língua"]) expect(findCommand(name)?.module.info.name).toBe("idioma");
  });

  test("opens in the language the app reports, with the current one checked", async () => {
    const page = (await IdiomaCommand.languagePage("", 0, platformId, "discord"))!;
    expect(page.content).toContain("English");
    expect(page.extraRows.flat().map(b => [b.text, b.arg])).toEqual([["Português", "pt"], ["✅ English", "en"]]);
  });

  test("a button saves the choice and redraws the message in that language", async () => {
    const page = (await IdiomaCommand.languagePage("pt", 0, platformId, "discord"))!;
    expect(page.content).toContain("português");
    expect(await UsersDB.getLocale("discord", platformId)).toBe("pt");
  });

  test("a language that doesn't exist changes nothing", async () => {
    expect(await IdiomaCommand.languagePage("xx", 0, platformId, "discord")).toBeNull();
    expect(await UsersDB.getLocale("discord", platformId)).toBe("pt");
  });
});

describe("the language reaches the command", () => {
  const fx = new TestFixtures();
  const platformId = `test-locale-${Date.now()}`;
  beforeAll(async () => {
    await bootstrapCommandeerWorkers();
    await fx.user({ displayName: "Test Locale", platform: "discord", platformId, language: "en-US" });
  });
  afterAll(() => fx.cleanup());

  test.each([["pt-BR", "pt"], ["en-US", "en"], [undefined, "en"]] as const)("app in %p", async (language, expected) => {
    const { default: Receita } = await import("../../commands/main/receita");
    const run = spyOn(Receita, "execute").mockResolvedValue();
    const ctx = fakeCtx({ name: "receita", authorId: platformId, platform: "discord" });
    ctx.message.author.language = language;
    await executeCommand(ctx);
    expect(run.mock.lastCall![0].locale).toBe(expected);
    run.mockRestore();
  });

  test("the /idioma choice wins over the app", async () => {
    const user = await UsersDB.getUserByPlatformAccount("discord", platformId);
    await UsersDB.setLanguage(user!.id, "pt");
    const { default: Receita } = await import("../../commands/main/receita");
    const run = spyOn(Receita, "execute").mockResolvedValue();
    const ctx = fakeCtx({ name: "receita", authorId: platformId, platform: "discord" });
    ctx.message.author.language = "en-US";
    await executeCommand(ctx);
    expect(run.mock.lastCall![0].locale).toBe("pt");
    run.mockRestore();
  });
});
