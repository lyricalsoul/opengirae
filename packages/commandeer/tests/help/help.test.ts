import { test, expect, describe, beforeAll, afterAll } from "bun:test";
import { TestFixtures } from "@girae/tests";
import { db } from "@girae/database/index";
import { users } from "@girae/database/schemas/users";
import { eq } from "drizzle-orm";
import type { Locale } from "@girae/i18n";
import { repliesIn } from "@girae/common/replies";
import { listCommands } from "../../loaders/commands";
import exported from "../../../../website/src/lib/commands.json";

// a static import deadlocks: the loader awaits this command, which imports the loader
const { CATEGORIES, publicCommands, renderPage } = await import("../../commands/main/commands");

describe("/help", () => {
  const fx = new TestFixtures();
  const userPlatformId = "test-help-user", adminPlatformId = "test-help-admin";
  const page = (arg: string, n = 0, authorId = userPlatformId, chatId = "1", locale: Locale = "pt") => renderPage(arg, n, authorId, "telegram", chatId, repliesIn(locale));

  beforeAll(async () => {
    await fx.user({ displayName: "Test Help", platform: "telegram", platformId: userPlatformId });
    const admin = await fx.user({ displayName: "Test Help Admin", platform: "telegram", platformId: adminPlatformId });
    await db.update(users).set({ isAdmin: true }).where(eq(users.id, admin.id));
  });
  afterAll(() => fx.cleanup());

  test("every public command is in exactly one category, and every listed name exists", () => {
    const listed = CATEGORIES.flatMap(c => c.commands);
    const publicNames = listCommands().filter(c => c.guards.length === 0).map(c => c.module.info.name);
    expect([...listed].sort()).toEqual([...publicNames].sort());
  });

  test("no name or alias belongs to two commands", () => {
    const names = listCommands().flatMap(({ module }) => [...new Set([module.info.name, ...(module.info.aliases ?? [])])]);
    expect(names.filter((name, i) => names.indexOf(name) !== i)).toEqual([]);
  });

  test("the home page has one button per category and no staff for a regular user", async () => {
    const home = (await page(""))!;
    expect(home.extraRows.flat().map(b => b.arg)).toEqual(CATEGORIES.map(c => c.id));
    expect(home.hasNext).toBe(false);
  });

  test("the pages of a category list all of its commands, and fit in a telegram message", async () => {
    for (const category of [...CATEGORIES.map(c => c.id), "staff"]) {
      let text = "", n = 0, hasNext = true;
      while (hasNext) {
        const result = (await page(category, n++, adminPlatformId))!;
        expect(result.content.length).toBeLessThan(3500);
        text += result.content;
        hasNext = result.hasNext;
      }
      for (const name of CATEGORIES.find(c => c.id === category)?.commands ?? ["addcard", "dar"]) expect(text).toContain(`/${name}`);
    }
  });

  test("the pages are in the reader's language", async () => {
    expect((await page("", 0, userPlatformId, "1", "en"))!.content).toContain("Pick a category");
    const trades = (await page("trocas", 0, userPlatformId, "1", "en"))!.content;
    expect(trades).toContain("/doar <user ID or name>");
    expect(trades).not.toMatch(/usuário|cartas/);
  });

  test("the open category's button goes back to the home page", async () => {
    const open = (await page("trocas"))!;
    expect(open.extraRows.flat().find(b => b.text.startsWith("✅"))?.arg).toBe("");
  });

  test("staff commands only open for admins or in the staff group", async () => {
    expect(await page("staff")).toBeNull();
    expect(await page("staff", 0, adminPlatformId)).not.toBeNull();
    expect(await page("staff", 0, userPlatformId, "-1004377125716")).not.toBeNull();
  });

  test("the website's list matches the bot (if not, run bun run commands:export)", () => {
    expect(exported).toEqual(publicCommands() as typeof exported);
  });
});
