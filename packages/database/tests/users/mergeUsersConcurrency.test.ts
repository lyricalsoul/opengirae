import { test, expect, describe, afterAll } from "bun:test";
import { TestFixtures } from "@girae/tests";
import { db } from "../../index";
import { users } from "../../schemas/users";
import { eq, sql } from "drizzle-orm";
import { UsersDB } from "../../users";

describe("UsersDB.mergeUsers under concurrency", () => {
  const fx = new TestFixtures();
  afterAll(() => fx.cleanup());

  test("coins spent from the secondary while the merge starts are not recreated on the main account", async () => {
    const main = (await fx.user({ displayName: "Test Merge Main" })).id;
    const secondary = (await fx.user({ displayName: "Test Merge Secondary" })).id;
    await db.update(users).set({ coins: 0 }).where(eq(users.id, main));
    await db.update(users).set({ coins: 1000 }).where(eq(users.id, secondary));

    let merge!: Promise<unknown>;
    await db.transaction(async tx => {
      await tx.update(users).set({ coins: sql`${users.coins} - 900` }).where(eq(users.id, secondary));
      merge = UsersDB.mergeUsers(main, secondary);
      // long enough for the merge to take its snapshot, or block on the row lock
      await Bun.sleep(300);
    });
    await merge;

    const [row] = await db.select().from(users).where(eq(users.id, main));
    expect(row!.coins).toBe(100);
  });
});
