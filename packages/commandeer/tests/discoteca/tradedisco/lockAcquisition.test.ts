import { test, expect, describe, afterAll } from "bun:test";
import { rawClient } from "@girae/common/queue";
import { discotecaTrade } from "../../../services/trade/kinds";

// exercises the real tradeLock.ts (SET NX, not GET-then-SET) tradedisco.ts uses to guard "already in a trade"
describe("tradedisco lock acquisition race", () => {
  const telegramId = `test-tradedisco-lock-${Date.now()}`;

  afterAll(async () => {
    await rawClient.del(discotecaTrade.lockKey(telegramId));
  });

  test("only one of many concurrent acquisitions on the same telegram id succeeds", async () => {
    const attempts = 20;
    const results = await Promise.all(
      Array.from({ length: attempts }, (_, i) =>
        discotecaTrade.tryAcquireLock(telegramId, { workflowID: `wf-${i}`, partnerId: 'partner' }))
    );

    const wins = results.filter(Boolean).length;
    expect(wins).toBe(1); // never 0 (the lock is acquirable), never >1 (no double-booking)
  });

  test("a released lock can be re-acquired", async () => {
    await rawClient.del(discotecaTrade.lockKey(telegramId));
    expect(await discotecaTrade.tryAcquireLock(telegramId, { workflowID: 'wf-first', partnerId: 'partner' })).toBe(true);
    expect(await discotecaTrade.tryAcquireLock(telegramId, { workflowID: 'wf-second', partnerId: 'partner' })).toBe(false); // still held

    await rawClient.del(discotecaTrade.lockKey(telegramId));
    expect(await discotecaTrade.tryAcquireLock(telegramId, { workflowID: 'wf-third', partnerId: 'partner' })).toBe(true); // free again after release
  });
});
