import { repliesIn } from "@girae/common/replies";
import { test, expect, describe, beforeAll, afterAll } from "bun:test";
import { DBOS } from "@dbos-inc/dbos-sdk";
import { bootstrapCommandeerWorkers, fakeCtx, TestFixtures, StandInWorkflow, awaitRecv, waitFor } from "@girae/tests";
import { rawClient } from "@girae/common/queue";
import { db } from "@girae/database/index";
import { users } from "@girae/database/schemas/users";
import { eq } from "drizzle-orm";
import PixCommand from "../../commands/main/pix";
import AddCommand from "../../commands/cards/add";
import TradeCommand from "../../commands/cards/trade";
import { passesGuards } from "../../services/guards";
import { executeCommand } from "../../services/commands";
import { cardTrade } from "../../services/trade/kinds";
import { claimGirar } from "../../services/gacha/girarClaim";

process.env.DITTO_URL = '';

describe("workflow event handling", () => {
  const fx = new TestFixtures();
  const a = `test-events-a-${Date.now()}`;
  const b = `test-events-b-${Date.now()}`;
  let aId: number;

  beforeAll(async () => {
    await bootstrapCommandeerWorkers();
    aId = (await fx.user({ displayName: "Events A", platformId: a })).id;
    await fx.user({ displayName: "Events B", platformId: b });
  });
  afterAll(async () => {
    await rawClient.del([cardTrade.lockKey(a)]);
    await rawClient.del([cardTrade.lockKey(b)]);
    await fx.cleanup();
  });

  test("a confirmation prompt waits as long as its buttons stay clickable", async () => {
    await db.update(users).set({ coins: 100000 }).where(eq(users.id, aId));
    const workflowID = `wf-prompt-${Date.now()}`;
    await DBOS.startWorkflow(PixCommand, { workflowID }).execute(fakeCtx({ name: 'pix', authorId: a, workflowID }), { target: b, amountRaw: '1000' });
    await awaitRecv(workflowID);
    const sleep = (await DBOS.listWorkflowSteps(workflowID))!.find(s => s.name === 'DBOS.sleep')!;
    await DBOS.cancelWorkflow(workflowID);
    // the step's output is the wake-up time
    expect(Number(sleep.output) - Date.now()).toBeGreaterThan(55 * 60 * 1000);
  });

  test("simultaneous offers in a trade are all kept", async () => {
    const workflowID = `wf-offers-${Date.now()}`;
    await DBOS.startWorkflow(StandInWorkflow, { workflowID }).park("trade:negotiation");
    await cardTrade.tryAcquireLock(a, { workflowID, partnerId: b });
    await rawClient.set(`trade:state:${workflowID}`, JSON.stringify({
      proposerTelegramId: a, targetTelegramId: b, offers: { proposer: {}, target: {} }, ready: { proposer: false, target: false }, dmChat: {}, dmMessageId: {},
    }), { EX: 60 });
    const cards = await Promise.all([1, 2, 3].map(async i => (await fx.card({ name: `Test Offer ${i}` })).id));
    for (const id of cards) await fx.ownCard(aId, id, 1);

    await Promise.all(cards.map(id => cardTrade.modifyOffer(a, 'none' as any, id, 'add', repliesIn('pt'))));

    const state = JSON.parse((await rawClient.get(`trade:state:${workflowID}`))!);
    expect(Object.keys(state.offers.proposer).map(Number).sort()).toEqual(cards.sort());
    await rawClient.del(cardTrade.lockKey(a));
  });

  test("a trade replayed after a restart keeps going instead of tripping over its own lock", async () => {
    const workflowID = `wf-replay-${Date.now()}`;
    await DBOS.startWorkflow(TradeCommand, { workflowID }).execute(fakeCtx({ name: 'trade', authorId: a, workflowID }), { target: b });
    await awaitRecv(workflowID);
    // a restart leaves the lock behind and re-runs the workflow from its recorded steps; forking at the last step does the same
    const steps = (await DBOS.listWorkflowSteps(workflowID))!;
    await DBOS.cancelWorkflow(workflowID);
    await rawClient.set(cardTrade.lockKey(a), JSON.stringify({ workflowID, partnerId: b }), { EX: 60 });
    await rawClient.set(cardTrade.lockKey(b), JSON.stringify({ workflowID, partnerId: a }), { EX: 60 });
    const replay = await DBOS.forkWorkflow(workflowID, steps.at(-1)!.functionID);
    await DBOS.send(replay.workflowID, { value: 'decline', clickerUserId: b, messageId: 'm' }, 'trade:invite');
    await replay.getResult();

    const names = (await DBOS.listWorkflowSteps(replay.workflowID))!.map(s => s.name);
    expect(names.filter(n => n === 'DBOS.recv').length).toBe(1);
    await rawClient.del(cardTrade.lockKey(a));
    await rawClient.del(cardTrade.lockKey(b));
  }, 15000);

  test("locks held by a dead workflow can be taken over; a live one's can't", async () => {
    const dead = `wf-dead-${Date.now()}`;
    await DBOS.startWorkflow(StandInWorkflow, { workflowID: dead }).park("trade:negotiation");
    expect(await cardTrade.tryAcquireLock(a, { workflowID: dead, partnerId: b })).toBe(true);
    expect(await claimGirar(a, 'chat', { workflowID: dead, kind: 'interactive' })).toBe(true);
    expect(await cardTrade.tryAcquireLock(a, { workflowID: 'other', partnerId: b })).toBe(false);
    expect(await claimGirar(a, 'chat', { workflowID: 'other', kind: 'interactive' })).toBe(false);

    await DBOS.cancelWorkflow(dead);
    expect(await cardTrade.tryAcquireLock(a, { workflowID: 'other', partnerId: b })).toBe(true);
    expect(await claimGirar(a, 'chat', { workflowID: 'other', kind: 'interactive' })).toBe(true);
    await rawClient.del(cardTrade.lockKey(a));
    await rawClient.del(`girar:active:${a}:chat`);
  });

  test("an unknown guard name denies access", async () => {
    expect(await passesGuards(['isAdmim'], fakeCtx({ name: 'x', authorId: a }))).toBe(false);
  });

  test("an argument named like an Object.prototype member is not a subcommand", async () => {
    // /girar has subcommands; "constructor" must fall through to its normal execute
    const cmd = fakeCtx({ name: 'girar', args: ['constructor'], authorId: a, chatId: 'proto' });
    await executeCommand(cmd);
    await waitFor(async () => rawClient.get(`girar:active:${a}:proto`), { timeoutMs: 3000, label: '/girar to start' });
    await DBOS.cancelWorkflow(cmd.workflowIDToBeAssigned);
    await rawClient.del(`girar:active:${a}:proto`);
  });
});
