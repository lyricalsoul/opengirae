import { test, expect, describe, beforeAll, afterAll } from "bun:test";
import { bootstrapCommandeerWorkers, fakeCtx, sentMessages, TestFixtures, waitFor } from "@girae/tests";
import { DBOS } from "@dbos-inc/dbos-sdk";
import { db } from "@girae/database/index";
import { users } from "@girae/database/schemas/users";
import { subcategoryGoals } from "@girae/database/schemas/cards";
import { eq } from "drizzle-orm";
import { findCommand } from "../../loaders/commands";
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

  test("the errors of arguments", async () => {
    const ctx = fakeCtx({ name: "card", args: ["-1"], authorId, platform: "telegram", locale: "en", chatId: authorId });
    expect(await resolveCommandArguments([{ name: "card", type: CommandArgumentType.CARD }], ctx, "/card")).toBeNull();
    await waitFor(() => sentMessages.some(m => plain(m).includes("I couldn't find a card with that ID")), { timeoutMs: 3000, label: "the card error" });
  });
});

// add a category here once its replies are translated
const TRANSLATED = ["girar"];

test("the translated commands have no portuguese left in the code", async () => {
  const names = [...CATEGORIES.filter(c => TRANSLATED.includes(c.id)).flatMap(c => c.commands), "idioma"];
  const left: string[] = [];
  const files = await Array.fromAsync(new Bun.Glob("commands/**/*.ts").scan(`${import.meta.dir}/../..`));
  for (const name of names) {
    const file = files.find(f => f.endsWith(`/${name}.ts`))!;
    const lines = (await Bun.file(`${import.meta.dir}/../../${file}`).text()).split("\n");
    // names of commands and languages stay, and the review group reads portuguese
    left.push(...lines.filter(l => /[áàâãéêíóôõúç]/i.test(l) && !/aliases:|^\s*\/\/|CANCELADO_PELO|const NAMES/.test(l)).map(l => `${file}: ${l.trim()}`));
  }
  expect(left).toEqual([]);
});
