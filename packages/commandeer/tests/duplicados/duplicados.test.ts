import { afterAll, beforeAll, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { bootstrapCommandeerWorkers, fakeCtx, sentMessages, TestFixtures, waitFor } from "@girae/tests";
import { db } from "@girae/database/index";
import { userCards } from "@girae/database/schemas/cards";
import DuplicadosCommand from "../../commands/cards/duplicados";

const fx = new TestFixtures();
const platformId = `test-dup-${Date.now()}`;
let categoryIds: number[], userId: number;

beforeAll(async () => {
  await bootstrapCommandeerWorkers();
  userId = (await fx.user({ displayName: "Test Dup", platform: "telegram", platformId })).id;
  categoryIds = [(await fx.category()).id, (await fx.category()).id];
  for (const [i, categoryId] of categoryIds.entries()) {
    const sub = await fx.subcategory({ categoryId, name: `Dup Sub ${Bun.randomUUIDv7()}` });
    const card = await fx.card({ name: `Dup Card ${i}`, subcategoryId: sub.id });
    await db.insert(userCards).values({ userId, cardId: card.id, count: i + 2 });
  }
  fx.onCleanup(async () => { await db.delete(userCards).where(eq(userCards.userId, userId)); });
});
afterAll(() => fx.cleanup());

const page = (arg: string) => DuplicadosCommand.duplicadosPage(arg, 0, platformId, "telegram");

test("shows a button for each category, the most copies first", async () => {
  await DuplicadosCommand.execute({ ...fakeCtx({ name: "duplicados", authorId: platformId, platform: "telegram" }), locale: "pt" });
  const message = await waitFor(() => sentMessages.find(m => String((m as { text?: string }).text).includes("Dup Card 1")), { label: "list", timeoutMs: 3000 });
  const text = String((message as { text?: string }).text);
  expect(text.indexOf("Dup Card 1")).toBeLessThan(text.indexOf("Dup Card 0"));
  for (const id of categoryIds) expect(JSON.stringify(message)).toContain(`:c${id}"`);
});

test("an open category shows only its cards, and its button goes back", async () => {
  const view = (await page(`c${categoryIds[0]}`))!;
  expect(view.content).toContain("Dup Card 0");
  expect(view.content).not.toContain("Dup Card 1");
  expect(view.extraRows.flat().find(b => b.text === "✅")?.arg).toBe("");
});

test("messages from before the buttons still turn pages", async () => {
  expect((await page(String(userId)))!.content).toContain("Dup Card 1");
});
