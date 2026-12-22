import { test, expect, describe, beforeAll, afterAll } from "bun:test";
import { TestFixtures } from "@girae/tests";
import { db } from "../../index";
import { userProfiles } from "../../schemas/users";
import { eq } from "drizzle-orm";
import { UsersDB } from "../../users";

describe("UsersDB.giveReputation", () => {
  const fx = new TestFixtures();
  let userId: number;

  beforeAll(async () => {
    userId = (await fx.user({ displayName: "Test Rep" })).id;
  });

  afterAll(() => fx.cleanup());

  test("gives one point and flips the giver's daily flag, then refuses until the reset", async () => {
    const targetId = (await fx.user({ displayName: "Test Rep Target" })).id;
    const reputation = () => db.select().from(userProfiles).where(eq(userProfiles.userId, targetId)).then(r => r[0]!.reputation);

    expect(await UsersDB.giveReputation(userId, targetId)).toBe(true);
    expect((await UsersDB.getUserById(userId))!.hasGivenRepToday).toBe(true);
    expect(await UsersDB.giveReputation(userId, targetId)).toBe(false);
    expect(await reputation()).toBe(1);
  });
});

// resetMidnightStats itself is deliberately not exercised here - it updates every
// row in `users` with no WHERE scoping (see packages/database/users.ts), so calling
// it from a test would reset every other user's daily-streak state in a shared dev DB.
