import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, spyOn, test } from "bun:test";
import { DBOS } from "@dbos-inc/dbos-sdk";
import { rawClient } from "@girae/common/queue";
import { repliesIn } from "@girae/common/replies";
import { CardsDB } from "@girae/database/cards";
import { MAX_ITEMS_PER_TRADE_SIDE as MAX } from "@girae/database/constants";
import { db } from "@girae/database/index";
import { userCards } from "@girae/database/schemas/cards";
import { TestFixtures } from "@girae/tests";
import { eq } from "drizzle-orm";
import { cardTrade } from "../../services/trade/kinds";

describe("two changes to a trade at the same time", () => {
  const fx = new TestFixtures();
  const stamp = Date.now();
  const [me, them] = [`test-offer-a-${stamp}`, `test-offer-b-${stamp}`];
  const workflowID = `wf-offer-${stamp}`;
  const stateKey = `trade:state:${workflowID}`;
  const say = repliesIn("pt");
  const cardOf: Record<string, number> = {};
  const spies: { mockRestore(): void }[] = [];

  beforeAll(async () => {
    for (const platformId of [me, them]) {
      const user = await fx.user({ displayName: "Test Offer", platform: "telegram", platformId });
      const { id } = await fx.card({ name: `Test Offer ${Bun.randomUUIDv7()}` });
      await fx.ownCard(user.id, id, 30);
      await CardsDB.setCardTradable(user.id, id, true);
      cardOf[platformId] = id;
      fx.onCleanup(async () => { await db.delete(userCards).where(eq(userCards.userId, user.id)); });
    }
  });
  beforeEach(async () => {
    // the workflow that draws the trade isn't running here
    spies.push(spyOn(DBOS, "send").mockImplementation((async () => undefined) as never));
    await rawClient.set(stateKey, JSON.stringify({ proposerTelegramId: me, targetTelegramId: them, offers: { proposer: {}, target: {} }, ready: { proposer: false, target: false }, dmChat: {}, dmMessageId: {} }));
    await cardTrade.tryAcquireLock(me, { workflowID, partnerId: them });
    await cardTrade.tryAcquireLock(them, { workflowID, partnerId: me });
  });
  afterEach(async () => {
    spies.splice(0).forEach(s => s.mockRestore());
    await rawClient.del([stateKey, cardTrade.lockKey(me), cardTrade.lockKey(them)]);
  });
  afterAll(() => fx.cleanup());

  const add = (who: string) => cardTrade.modifyOffer(who, "telegram", cardOf[who]!, "add", say);
  const offers = async () => JSON.parse((await rawClient.get(stateKey))!).offers;

  test("none is lost, from one side or both", async () => {
    const results = await Promise.all([me, them].flatMap(who => Array.from({ length: MAX + 2 }, () => add(who))));
    expect(results.filter(r => r.ok)).toHaveLength(MAX * 2);
    expect(await offers()).toEqual({ proposer: { [cardOf[me]!]: MAX }, target: { [cardOf[them]!]: MAX } });
  });

  // a redis that takes seconds used to outlast the lock, and the late one wrote over the other
  test("one that read before the other wrote starts over", async () => {
    const realGet = rawClient.get.bind(rawClient);
    let reads = 0;
    spies.push(spyOn(rawClient, "get").mockImplementation((async (key: string) => {
      const value = await realGet(key);
      // the first read is to find the trade, the second to change it
      if (key === stateKey && ++reads === 2) await add(them);
      return value;
    }) as never));
    expect((await add(me)).ok).toBe(true);
    expect(await offers()).toEqual({ proposer: { [cardOf[me]!]: 1 }, target: { [cardOf[them]!]: 1 } });
  });

  test("a trade that was cancelled meanwhile stays cancelled", async () => {
    const realGet = rawClient.get.bind(rawClient);
    let reads = 0;
    spies.push(spyOn(rawClient, "get").mockImplementation((async (key: string) => {
      const value = await realGet(key);
      if (key === stateKey && ++reads === 2) await rawClient.del(stateKey);
      return value;
    }) as never));
    expect((await add(me)).ok).toBe(false);
    expect(await rawClient.exists(stateKey)).toBe(0);
  });
});
