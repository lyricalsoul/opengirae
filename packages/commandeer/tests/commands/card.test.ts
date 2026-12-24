import { bootstrapCommandeerWorkers, fakeCtx, sentMessages, waitFor } from "@girae/tests";
import { CommandArgumentType } from "@girae/common/commands";
import { resolveCommandArguments } from "../../services/commandArguments";
import { repliesIn } from "@girae/common/replies";
import { test, expect, describe, beforeAll, afterAll } from "bun:test";
import { TestFixtures } from "@girae/tests";
import { renderCardSearchResults } from "../../services/cards/search";

describe("renderCardSearchResults", () => {
  const fx = new TestFixtures();
  const prefix = `Test Card Search ${Date.now()}`;

  beforeAll(async () => {
    const categoryId = (await fx.category({ name: `${prefix} Category` })).id;
    const subcategoryId = (await fx.subcategory({ categoryId, name: `${prefix} Subcategory` })).id;
    for (let i = 0; i < 15; i++) await fx.card({ name: `${prefix} ${i}`, subcategoryId });
  });

  afterAll(() => fx.cleanup());

  test("paginates results 10 at a time and reports totalPages/hasNext correctly", async () => {
    const page0 = await renderCardSearchResults(prefix, 0, repliesIn('pt'));
    expect(page0.totalPages).toBe(2);
    expect(page0.hasNext).toBe(true);
    expect(page0.content).toContain("15");

    const page1 = await renderCardSearchResults(prefix, 1, repliesIn('pt'));
    expect(page1.hasNext).toBe(false);
  });

  test("a query with no matches reports zero results without throwing", async () => {
    const result = await renderCardSearchResults(`${prefix}-zzz-nomatch`, 0, repliesIn('pt'));
    expect(result.content).toContain("**0**");
    expect(result.totalPages).toBe(1);
  });
});

test("a long search has no page buttons: their data would go over telegram's 64 bytes", async () => {
  await bootstrapCommandeerWorkers();
  const fx = new TestFixtures();
  try {
    const name = `Test Busca Comprida Demais Para Um Botão ${Date.now()}`;
    for (let i = 0; i < 12; i++) await fx.card({ name: `${name} ${i}` });
    const authorId = `test-long-search-${Date.now()}`;
    const ctx = fakeCtx({ name: "card", args: name.split(" "), authorId, platform: "telegram", chatId: authorId });
    expect(await resolveCommandArguments([{ name: "card", type: CommandArgumentType.CARD, paginatedAmbiguous: true }], ctx, { name: "card" })).toBeNull();
    const sent = await waitFor(() => sentMessages.find(m => m.chatId === authorId), { timeoutMs: 3000 });
    const buttons = (sent.replyMarkup?.inline_keyboard ?? []).flat() as { callback_data?: string }[];
    expect(buttons.every(b => Buffer.byteLength(b.callback_data ?? "") <= 64)).toBe(true);
  } finally {
    await fx.cleanup();
  }
});
