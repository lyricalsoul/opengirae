import { test, expect, describe, beforeAll, afterAll } from "bun:test";
import { bootstrapCommandeerWorkers, fakeCtx, sentMessages, TestFixtures, waitFor } from "@girae/tests";
import { DBOS } from "@dbos-inc/dbos-sdk";
import { db } from "@girae/database/index";
import { users } from "@girae/database/schemas/users";
import { subcategoryGoals, userCards } from "@girae/database/schemas/cards";
import { CardsDB } from "@girae/database/cards";
import { eq } from "drizzle-orm";
import { findCommand, findPage, findQuickView } from "../../loaders/commands";
import { resolveCommandArguments } from "../../services/commandArguments";
import { CommandArgumentType } from "@girae/common/commands";

const { CATEGORIES } = await import("../../commands/main/commands");

const plain = (m: (typeof sentMessages)[number]) =>
  String(m.text ?? m.caption ?? "").replaceAll("&#39;", "'").replaceAll("&lt;", "<").replaceAll("&gt;", ">");

describe("the replies of the translated commands, in english", () => {
  const fx = new TestFixtures();
  const authorId = `test-english-${Date.now()}`;
  let userId: number;

  beforeAll(async () => {
    await bootstrapCommandeerWorkers();
    userId = (await fx.user({ displayName: "Test English", platform: "telegram", platformId: authorId, language: "en" })).id;
    fx.onCleanup(async () => { await db.delete(subcategoryGoals).where(eq(subcategoryGoals.userId, userId)); });
  });
  afterAll(() => fx.cleanup());

  async function send(name: string, args: string[], expected: string) {
    const { module } = findCommand(name)!;
    const ctx = fakeCtx({ name, args, authorId, platform: "telegram", locale: "en", chatId: authorId });
    const parsed = module.info.useWorkflow && name === "pix" ? [{ target: args[0], amountRaw: args[1] }] : [];
    if (module.info.useWorkflow) await (await (DBOS.startWorkflow(module, { workflowID: ctx.workflowIDToBeAssigned }) as any).execute(ctx, ...parsed)).getResult();
    else await (module as any).execute(ctx, ...parsed);
    await waitFor(() => sentMessages.some(m => plain(m).includes(expected)), { timeoutMs: 3000, label: `"${expected}" from /${name}` });
  }

  test("the money commands", async () => {
    await send("balance", [], "Tester's finances");
    await send("receita", [], "Giraê's Revenue Service");
    await send("daily", [], "in a row");
    await send("daily", [], "You've already collected your daily today");
    await send("pix", [authorId, "5000"], "You can't send a pix to yourself");
    await send("pix", [authorId], "Usage:");
  });

  test("the draw commands", async () => {
    await send("quero", [], "Favorite collections");
    await send("quero", ["zzzznothing"], "I couldn't find a collection with that name");
    await send("girarauto", [], "/girarauto <amount|*|all> [category]");
    await send("girarauto", ["5"], "You haven't picked a favorite collection yet");
    await send("clear", [], "You don't have a pending draw, trade or upload");
    await db.update(users).set({ usedDraws: 24, maxDraws: 24 }).where(eq(users.id, userId));
    await send("girar", [], "You'll get more");
  });

  test("the card commands", async () => {
    const categoryId = (await fx.category({ name: "Test English Category" })).id;
    const subcategoryId = (await fx.subcategory({ categoryId, name: "Test English Collection" })).id;
    const cardId = (await fx.card({ name: "Test English Card", subcategoryId })).id;
    const page = async (name: string, arg: string) => {
      const { module, methodName } = findPage(name)!;
      return (await (module as any)[methodName](arg, 0, authorId, "telegram", authorId)).content as string;
    };

    await send("cts", [], "You don't have any cards yet");
    await send("cards", [], "See your cards here");
    await send("cols", [], "See your progress here");
    await send("cativeiros", [], "You don't have enough copies of any card");
    await send("duplicados", [], "You don't have any duplicate cards");

    fx.onCleanup(async () => { await db.delete(userCards).where(eq(userCards.userId, userId)); });
    await CardsDB.addUserCard(userId, cardId, 1);
    await CardsDB.addUserCard(userId, cardId, 1);

    expect(await page("cts", "")).toContain("**Test English**'s cards");
    expect(await page("duplicados", String(userId))).toContain("`1` duplicate card.");
    expect(await page("cat", String(categoryId))).toContain("Collections in total: `1`");
    const collection = await page("clc", `16:${subcategoryId}`);
    expect(collection).toContain("`1` of **1** cards in your collection");
    expect(collection).toContain("Showing only cards **that you own and that you have extras of** (`1` found)");
    expect(await page("clcimg", `:${subcategoryId}`)).toContain("Card `1` of **1**");
    expect(await page("cardsearch", "Test English Card")).toContain("Use the ID to pick one.");

    const info = findQuickView("cardinfo")!;
    expect(await (info.module as any)[info.methodName](String(cardId), authorId, "telegram")).toContain("1 person has this card");
  });

  test("the errors of arguments", async () => {
    const ctx = fakeCtx({ name: "card", args: ["-1"], authorId, platform: "telegram", locale: "en", chatId: authorId });
    expect(await resolveCommandArguments([{ name: "card", type: CommandArgumentType.CARD }], ctx, "/card")).toBeNull();
    await waitFor(() => sentMessages.some(m => plain(m).includes("I couldn't find a card with that ID")), { timeoutMs: 3000, label: "the card error" });
  });
});

// add a category here once its replies are translated
const TRANSLATED = ["girar", "cards"];

test("the translated commands have no portuguese left in the code", async () => {
  const names = [...CATEGORIES.filter(c => TRANSLATED.includes(c.id)).flatMap(c => c.commands), "idioma"];
  const left: string[] = [];
  const files = await Array.fromAsync(new Bun.Glob("commands/**/*.ts").scan(`${import.meta.dir}/../..`));
  for (const name of names) {
    const file = files.find(f => f.endsWith(`/${name}.ts`))!;
    const lines = (await Bun.file(`${import.meta.dir}/../../${file}`).text()).split("\n");
    // names of commands and languages stay, and so does what only the staff reads (end those lines with `// staff`)
    left.push(...lines.filter(l => /[áàâãéêíóôõúç]/i.test(l) && !/aliases:|^\s*\/\/|\/\/ staff$|const NAMES|@CommandArgument|rarityName ===|name: '\w+', type: CommandArgumentType/.test(l)).map(l => `${file}: ${l.trim()}`));
  }
  expect(left).toEqual([]);
});
