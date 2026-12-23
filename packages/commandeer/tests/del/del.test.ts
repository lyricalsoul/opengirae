import { test, expect, describe, beforeAll, afterAll } from "bun:test";
import { TestFixtures, fakeCtx, bootstrapCommandeerWorkers } from "@girae/tests";
import { DBOS } from "@dbos-inc/dbos-sdk";
import { CardsDB } from "@girae/database/cards";
import DelCommand from "../../commands/cards/del";

describe("/del", () => {
  const fx = new TestFixtures();
  const platformId = `test-del-${Date.now()}`;
  let userId: number, cardId: number;

  beforeAll(async () => {
    await bootstrapCommandeerWorkers();
    userId = (await fx.user({ displayName: "Test Del", platform: 'telegram', platformId })).id;
    cardId = (await fx.card({ name: `Test Del Card ${Date.now()}` })).id;
    await fx.ownCard(userId, cardId, 6);
  });
  afterAll(() => fx.cleanup());

  const owned = async () => (await CardsDB.getUserCard(userId, cardId))?.count ?? 0;

  test("id:quantity discards that many copies, and adds up with a repeated id", async () => {
    const workflowID = Bun.randomUUIDv7();
    const ctx = fakeCtx({ name: 'del', authorId: platformId, platform: 'telegram', workflowID });
    const handle = await DBOS.startWorkflow(DelCommand, { workflowID }).execute(ctx, { ids: `${cardId}:3 ${cardId}` });
    await DBOS.send(workflowID, { value: true }, 'del:confirm');
    await handle.getResult();
    expect(await owned()).toBe(2);
  });

  test("a quantity of zero discards nothing", async () => {
    const workflowID = Bun.randomUUIDv7();
    const ctx = fakeCtx({ name: 'del', authorId: platformId, platform: 'telegram', workflowID });
    const handle = await DBOS.startWorkflow(DelCommand, { workflowID }).execute(ctx, { ids: `${cardId}:0` });
    await handle.getResult();
    expect(await owned()).toBe(2);
  });
});
