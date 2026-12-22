import { test, expect, describe, beforeAll, afterAll } from "bun:test";
import { mockTelegram, bootstrapCommandeerWorkers, fakeCtx, TestFixtures, waitFor } from "@girae/tests";
import { DBOS } from "@dbos-inc/dbos-sdk";
import { rawClient } from "@girae/common/queue";
import { db } from "@girae/database/index";
import { userCards, trades } from "@girae/database/schemas/cards";
import { userDiscoteca } from "@girae/database/schemas/discoteca";
import { and, eq, or } from "drizzle-orm";
import TradeCommand from "../../commands/cards/trade";
import TradeDiscoCommand from "../../commands/discoteca/tradedisco";
import AddCommand from "../../commands/cards/add";
import AddDiscoCommand from "../../commands/discoteca/adddisco";
import StartCommand from "../../commands/main/start";

mockTelegram();
process.env.DITTO_URL = '';

const kinds = [
  { prefix: 'trade', trade: TradeCommand, add: AddCommand, ready: (id: string) => TradeCommand.tradeReady('', id) },
  { prefix: 'tradedisco', trade: TradeDiscoCommand, add: AddDiscoCommand, ready: (id: string) => TradeDiscoCommand.tradeReadyDisco('', id) },
];

describe.each(kinds)("/$prefix from invite to finished trade", ({ prefix, trade, add, ready }) => {
  const fx = new TestFixtures();
  const proposer = `test-${prefix}-flow-a-${Date.now()}`;
  const target = `test-${prefix}-flow-b-${Date.now()}`;
  const workflowID = `wf-${prefix}-flow-${Date.now()}`;
  let proposerId: number, targetId: number, itemA: number, itemB: number;

  const owned = async (userId: number, itemId: number) => prefix === 'trade'
    ? (await db.select().from(userCards).where(and(eq(userCards.userId, userId), eq(userCards.cardId, itemId))))[0]?.count ?? 0
    : (await db.select().from(userDiscoteca).where(and(eq(userDiscoteca.userId, userId), eq(userDiscoteca.entryId, itemId))))[0]?.count ?? 0;

  const giveItem = async (userId: number) => {
    if (prefix === 'trade') {
      const { id } = await fx.card({ name: `Test Trade Flow ${Bun.randomUUIDv7()}` });
      await fx.ownCard(userId, id, 1);
      return id;
    }
    const { id } = await fx.discotecaEntry();
    await db.insert(userDiscoteca).values({ userId, entryId: id, count: 1, tradable: true });
    return id;
  };

  beforeAll(async () => {
    process.env.PORT = '0';
    await bootstrapCommandeerWorkers();
    proposerId = (await fx.user({ displayName: "Flow Proposer", platformId: proposer })).id;
    targetId = (await fx.user({ displayName: "Flow Target", platformId: target })).id;
    itemA = await giveItem(proposerId);
    itemB = await giveItem(targetId);
    fx.onCleanup(async () => {
      await db.delete(trades).where(or(eq(trades.user1Id, proposerId), eq(trades.user2Id, proposerId)));
      await db.delete(userCards).where(or(eq(userCards.userId, proposerId), eq(userCards.userId, targetId)));
      await db.delete(userDiscoteca).where(or(eq(userDiscoteca.userId, proposerId), eq(userDiscoteca.userId, targetId)));
    });
  });

  afterAll(() => fx.cleanup());

  test("the items change hands and both users are unlocked", async () => {
    const handle = await DBOS.startWorkflow(trade as typeof TradeCommand, { workflowID }).execute(fakeCtx({ name: prefix, authorId: proposer, workflowID }), { target });
    await DBOS.send(workflowID, { value: 'accept', clickerUserId: target, messageId: 'group-msg' }, `${prefix}:invite`);

    const state = async () => JSON.parse(await rawClient.get(`${prefix}:state:${workflowID}`) ?? 'null');
    await waitFor(state, { label: 'the negotiation to open' });

    for (const id of [proposer, target]) await StartCommand.execute(fakeCtx({ name: 'start', authorId: id, chatId: `dm-${id}` }), { payload: prefix });
    await waitFor(async () => { const s = await state(); return s?.dmChat.proposer && s?.dmChat.target; }, { timeoutMs: 3000, label: 'both DMs to be registered' });

    await add.execute(fakeCtx({ name: 'add', authorId: proposer, args: [String(itemA)] }));
    await add.execute(fakeCtx({ name: 'add', authorId: target, args: [String(itemB)] }));
    await Promise.all([ready(proposer), ready(target)]);
    for (const clickerUserId of [proposer, target]) await DBOS.send(workflowID, { value: 'finalize', clickerUserId, messageId: 'group-msg' }, `${prefix}:finalize`);
    await handle.getResult();

    expect([await owned(proposerId, itemA), await owned(proposerId, itemB)]).toEqual([0, 1]);
    expect([await owned(targetId, itemA), await owned(targetId, itemB)]).toEqual([1, 0]);
    expect(await rawClient.exists([`${prefix}:lock:${proposer}`])).toBe(0);
    expect(await rawClient.exists([`${prefix}:lock:${target}`])).toBe(0);
  }, 15000);
});
