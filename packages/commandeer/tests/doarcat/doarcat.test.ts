import { test, expect, describe, beforeAll, afterAll } from "bun:test";
import { sentMessages, bootstrapCommandeerWorkers, fakeCtx, TestFixtures, waitFor } from "@girae/tests";
import { DBOS } from "@dbos-inc/dbos-sdk";
import { CardsDB } from "@girae/database/cards";
import { db } from "@girae/database/index";
import { userCards, trades } from "@girae/database/schemas/cards";
import { auditLogs } from "@girae/database/schemas/audit";
import { eq, and, inArray, or } from "drizzle-orm";
import DoarCatCommand from "../../commands/cards/doarcat";

describe("/doarcat donates every card a user owns in a category", () => {
  const fx = new TestFixtures();
  const donor = `test-doarcat-donor-${Date.now()}`, recipient = `test-doarcat-recipient-${Date.now()}`;
  let donorId: number, recipientId: number, categoryId: number, emptyCategoryId: number;
  let first: number, second: number, secondary: number;

  beforeAll(async () => {
    await bootstrapCommandeerWorkers();
    donorId = (await fx.user({ displayName: "Test DoarCat Donor", platform: 'telegram', platformId: donor })).id;
    recipientId = (await fx.user({ displayName: "Test DoarCat Recipient", platform: 'telegram', platformId: recipient })).id;
    categoryId = (await fx.category({ name: `Test DoarCat ${Date.now()}` })).id;
    emptyCategoryId = (await fx.category({ name: `Test DoarCat Empty ${Date.now()}` })).id;
    const card = async (name: string, category: number) =>
      (await fx.card({ name, subcategoryId: (await fx.subcategory({ categoryId: category, name: `${name} sub ${Date.now()}` })).id })).id;
    first = await card('DoarCat One', categoryId);
    second = await card('DoarCat Two', categoryId);
    secondary = await card('DoarCat Elsewhere', (await fx.category({ name: `Test DoarCat Other ${Date.now()}` })).id);

    fx.onCleanup(async () => {
      const both = [donorId, recipientId];
      await db.delete(trades).where(or(inArray(trades.user1Id, both), inArray(trades.user2Id, both)));
      await db.delete(auditLogs).where(eq(auditLogs.actorUserId, donorId));
      await db.delete(userCards).where(inArray(userCards.userId, both));
    });
  });
  afterAll(() => fx.cleanup());

  const count = async (userId: number, cardId: number) =>
    (await db.select().from(userCards).where(and(eq(userCards.userId, userId), eq(userCards.cardId, cardId))))[0]?.count ?? 0;

  async function run(target: number, answer?: boolean) {
    const workflowID = Bun.randomUUIDv7();
    const ctx = fakeCtx({ name: 'doarcat', authorId: donor, platform: 'telegram', workflowID });
    const handle = await DBOS.startWorkflow(DoarCatCommand, { workflowID }).execute(ctx, { target: recipient, category: (await CardsDB.getCategory(target))! });
    if (answer !== undefined) await DBOS.send(workflowID, { value: answer }, 'doarcat:confirm');
    await handle.getResult();
  }
  const textsSince = (start: number) => sentMessages.slice(start).map(m => m.text ?? '').join('\n');

  test("a no moves nothing", async () => {
    await fx.ownCard(donorId, first, 2);
    await fx.ownCard(donorId, second, 1);
    await fx.ownCard(donorId, secondary, 1);
    await run(categoryId, false);
    expect(await count(donorId, first)).toBe(2);
  });

  test("a yes moves every collection of the category and nothing else, and staff can find it in the history", async () => {
    const start = sentMessages.length;
    await run(categoryId, true);
    expect([await count(donorId, first), await count(donorId, second), await count(donorId, secondary)]).toEqual([0, 0, 1]);
    expect([await count(recipientId, first), await count(recipientId, second), await count(recipientId, secondary)]).toEqual([2, 1, 0]);
    await waitFor(() => textsSince(start).includes('Pronto!'));
    expect(textsSince(start)).toContain('da categoria');
    expect(textsSince(start)).toContain('<strong>3</strong> cards');

    const [log] = await db.select().from(auditLogs).where(eq(auditLogs.actorUserId, donorId));
    expect(log!.action).toBe('card.doar');
    expect((log!.metadata as any).cards).toHaveLength(2);
  });

  test("with nothing there it says so instead of asking", async () => {
    const start = sentMessages.length;
    await run(emptyCategoryId);
    await waitFor(() => textsSince(start).includes('não tem nenhum card da categoria'));
  });
});
