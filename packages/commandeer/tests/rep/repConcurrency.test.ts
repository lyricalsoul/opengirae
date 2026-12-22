import { test, expect, describe, beforeAll, afterAll } from "bun:test";
import { mockTelegram, bootstrapCommandeerWorkers, fakeCtx, TestFixtures } from "@girae/tests";
import { db } from "@girae/database/index";
import { userProfiles } from "@girae/database/schemas/users";
import { eq } from "drizzle-orm";
import RepCommand from "../../commands/users/rep";

mockTelegram();

describe("/rep sent several times at once", () => {
  const fx = new TestFixtures();
  const giver = `test-rep-race-giver-${Date.now()}`;
  const target = `test-rep-race-target-${Date.now()}`;
  let targetId: number;

  beforeAll(async () => {
    process.env.PORT = '0';
    await bootstrapCommandeerWorkers();
    await fx.user({ displayName: "Test Rep Race Giver", platformId: giver });
    targetId = (await fx.user({ displayName: "Test Rep Race Target", platformId: target })).id;
  });

  afterAll(() => fx.cleanup());

  test("gives a single point", async () => {
    await Promise.all(Array.from({ length: 5 }, () => RepCommand.execute(fakeCtx({ name: 'rep', authorId: giver }), { target })));

    const [profile] = await db.select().from(userProfiles).where(eq(userProfiles.userId, targetId));
    expect(profile!.reputation).toBe(1);
  });
});
