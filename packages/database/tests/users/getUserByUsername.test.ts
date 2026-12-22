import { test, expect, describe, beforeAll, afterAll } from "bun:test";
import { TestFixtures } from "@girae/tests";
import { db } from "../../index";
import { users } from "../../schemas/users";
import { eq } from "drizzle-orm";
import { UsersDB } from "../../users";

describe("UsersDB.getUserByUsername", () => {
  const fx = new TestFixtures();
  const tag = Bun.randomUUIDv7().replaceAll('-', '');
  let lookalikeId: number;
  let realId: number;

  beforeAll(async () => {
    lookalikeId = (await fx.user({ displayName: "Lookalike" })).id;
    realId = (await fx.user({ displayName: "Real" })).id;
    await db.update(users).set({ username: `joaoXsilva${tag}` }).where(eq(users.id, lookalikeId));
  });

  afterAll(() => fx.cleanup());

  test("an underscore only matches an underscore", async () => {
    expect(await UsersDB.getUserByUsername(`joao_silva${tag}`)).toBeUndefined();
  });

  test("ignores case", async () => {
    await db.update(users).set({ username: `Joao_Silva${tag}` }).where(eq(users.id, realId));
    expect((await UsersDB.getUserByUsername(`joao_silva${tag}`))?.id).toBe(realId);
  });
});
