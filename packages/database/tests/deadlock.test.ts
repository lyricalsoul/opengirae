import { test, expect, describe, afterAll } from "bun:test";
import { eq } from "drizzle-orm";
import { TestFixtures } from "@girae/tests";
import { maybeTransaction } from "../decorators";
import { users } from "../schemas/users";

const lockBoth = maybeTransaction('lockBothForDeadlockTest', async (client, first: number, second: number, bothHoldOne: () => Promise<void>) => {
  await client.update(users).set({ coins: 1 }).where(eq(users.id, first));
  await bothHoldOne();
  await client.update(users).set({ coins: 1 }).where(eq(users.id, second));
  return first;
});

describe("maybeTransaction", () => {
  const fx = new TestFixtures();
  afterAll(() => fx.cleanup());

  test("two that lock the same rows in opposite orders both finish", async () => {
    const [a, b] = [(await fx.user({ displayName: "Test Deadlock A" })).id, (await fx.user({ displayName: "Test Deadlock B" })).id];
    let holding = 0;
    const { promise, resolve } = Promise.withResolvers<void>();
    const bothHoldOne = () => { if (++holding >= 2) resolve(); return promise; };
    expect(await Promise.all([lockBoth(a, b, bothHoldOne), lockBoth(b, a, bothHoldOne)])).toEqual([a, b]);
    // one of them ran again
    expect(holding).toBe(3);
  });
});
