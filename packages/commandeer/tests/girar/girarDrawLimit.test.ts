import { test, expect, describe, spyOn, beforeAll, beforeEach, afterAll } from "bun:test";
import { DBOS } from "@dbos-inc/dbos-sdk";
import { bootstrapCommandeerWorkers, fakeCtx, TestFixtures } from "@girae/tests";
import { db } from "@girae/database/index";
import { users } from "@girae/database/schemas/users";
import { userCards, cardDrawHistory, categories } from "@girae/database/schemas/cards";
import { eq, sum } from "drizzle-orm";
import { CardsDB } from "@girae/database/cards";
import GirarCommand from "../../commands/main/girar";

// the girar claim is per chat, so the same user can legitimately have one running in each of several chats
describe("/girar in several chats at once never spends more draws than the user has", () => {
  const fx = new TestFixtures();
  const authorId = `test-girar-limit-${Date.now()}`;
  let userId: number;
  let categoryId: number;
  let subcategoryId: number;

  beforeAll(async () => {
    await bootstrapCommandeerWorkers();
    userId = (await fx.user({ displayName: "Test Girar Limit", platformId: authorId })).id;
    categoryId = (await fx.category({ name: `Test Limit Category ${Date.now()}`, emoji: "🧪" })).id;
    await db.update(categories).set({ subcategoriesOnDraw: 1 }).where(eq(categories.id, categoryId));
    subcategoryId = (await fx.subcategory({ categoryId, name: "Test Limit Sub" })).id;
    await fx.card({ name: "Test Limit Card", subcategoryId });
    fx.onCleanup(clearDraws);
  });

  const clearDraws = async () => {
    await db.delete(cardDrawHistory).where(eq(cardDrawHistory.userId, userId));
    await db.delete(userCards).where(eq(userCards.userId, userId));
  };

  beforeEach(clearDraws);
  afterAll(() => fx.cleanup());

  const ctxFor = (chat: string, workflowID?: string) => fakeCtx({ name: 'girar', authorId, chatId: `${chat}-${authorId}`, workflowID });
  const outcome = async () => {
    const [user] = await db.select({ usedDraws: users.usedDraws }).from(users).where(eq(users.id, userId));
    const [owned] = await db.select({ total: sum(userCards.count) }).from(userCards).where(eq(userCards.userId, userId));
    return { usedDraws: user!.usedDraws, cards: Number(owned?.total ?? 0) };
  };

  test("/girar * in three chats", async () => {
    await db.update(users).set({ maxDraws: 10, usedDraws: 0 }).where(eq(users.id, userId));

    // it picks among every category, and a draw that lands on another test's empty one isn't spent
    const mine = (await CardsDB.getCategories()).filter(c => c.id === categoryId);
    const onlyMine = spyOn(CardsDB, 'getCategories').mockResolvedValue(mine);
    try {
      await Promise.all(['a', 'b', 'c'].map(chat => GirarCommand.all(ctxFor(chat))));
    } finally {
      onlyMine.mockRestore();
    }

    expect(await outcome()).toEqual({ usedDraws: 10, cards: 10 });
  }, 20000);

  test("interactive /girar in three chats with one draw left", async () => {
    await db.update(users).set({ maxDraws: 10, usedDraws: 9 }).where(eq(users.id, userId));

    const handles = await Promise.all(['d', 'e', 'f'].map(async chat => {
      const workflowID = `wf-limit-${chat}-${authorId}`;
      const handle = await DBOS.startWorkflow(GirarCommand, { workflowID }).execute(ctxFor(chat, workflowID));
      await DBOS.send(workflowID, { value: categoryId }, GirarCommand.CATEGORY_SELECTED_EVENT);
      await DBOS.send(workflowID, { value: subcategoryId }, GirarCommand.SUBCATEGORY_SELECTED_EVENT);
      return handle;
    }));
    await Promise.all(handles.map(h => h.getResult()));

    expect(await outcome()).toEqual({ usedDraws: 10, cards: 1 });
  }, 20000);
});
