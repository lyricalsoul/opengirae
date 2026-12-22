import { test, expect, describe, beforeAll, afterAll } from "bun:test";
import { mockTelegram, bootstrapCommandeerWorkers, fakeCtx, TestFixtures } from "@girae/tests";
import { db } from "@girae/database/index";
import { users } from "@girae/database/schemas/users";
import { UsersDB } from "@girae/database/users";
import { EconomyDB } from "@girae/database/economy";
import { eq } from "drizzle-orm";
import DailyCommand from "../../commands/main/daily";

mockTelegram();

describe("/daily sent several times at once", () => {
  const fx = new TestFixtures();
  const authorId = `test-daily-race-${Date.now()}`;
  let userId: number;

  beforeAll(async () => {
    process.env.PORT = '0';
    await bootstrapCommandeerWorkers();
    userId = (await fx.user({ displayName: "Test Daily Race", platformId: authorId })).id;
    await db.update(users).set({ coins: 0, maxDraws: 24, hasGottenDaily: false, dailyStreak: 29 }).where(eq(users.id, userId));
  });

  afterAll(() => fx.cleanup());

  test("pays the coins and the day-30 draws exactly once", async () => {
    const reward = await EconomyDB.applyIncomeInflation(1000);
    await Promise.all(Array.from({ length: 5 }, () => DailyCommand.execute(fakeCtx({ name: 'daily', authorId }))));

    const user = await UsersDB.getUserById(userId);
    expect({ coins: user!.coins, maxDraws: user!.maxDraws, streak: user!.dailyStreak }).toEqual({ coins: reward, maxDraws: 26, streak: 30 });
  });
});
