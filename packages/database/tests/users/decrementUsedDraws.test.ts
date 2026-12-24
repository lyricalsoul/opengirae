import { test, expect, describe, beforeAll, afterAll } from "bun:test";
import { TestFixtures } from "@girae/tests";
import { eq, inArray } from "drizzle-orm";
import { db } from "../../index";
import { users } from "../../schemas/users";
import { UsersDB } from "../../users";

describe("UsersDB.decrementUsedDrawsWithClient", () => {
  const fx = new TestFixtures();
  const cases = {
    justFilled: { usedDraws: 2, notifyDrawsFull: true },
    filledFromOne: { usedDraws: 1, notifyDrawsFull: true },
    notYet: { usedDraws: 3, notifyDrawsFull: true },
    alreadyFull: { usedDraws: 0, notifyDrawsFull: true },
    hasBonus: { usedDraws: -5, notifyDrawsFull: true },
    didNotAsk: { usedDraws: 2, notifyDrawsFull: false },
    banned: { usedDraws: 2, notifyDrawsFull: true, isBanned: true },
  };
  const ids = {} as Record<keyof typeof cases, number>;

  beforeAll(async () => {
    for (const [name, values] of Object.entries(cases)) {
      const { id } = await fx.user({ displayName: `Test Decrement ${name}` });
      ids[name as keyof typeof cases] = id;
      await db.update(users).set(values).where(eq(users.id, id));
    }
  });

  afterAll(() => fx.cleanup());

  test("gives draws back and returns only who asked to know and just filled up", async () => {
    const mine = Object.values(ids);
    let filled: number[] = [];
    let after: { id: number; usedDraws: number }[] = [];
    // rolled back: this one updates every user in the database
    await db.transaction(async tx => {
      filled = await UsersDB.decrementUsedDrawsWithClient(tx, 2);
      after = await tx.select({ id: users.id, usedDraws: users.usedDraws }).from(users).where(inArray(users.id, mine));
      tx.rollback();
    }).catch(() => {});

    expect(filled.filter(id => mine.includes(id)).sort((a, b) => a - b)).toEqual([ids.justFilled, ids.filledFromOne]);
    const used = Object.fromEntries(after.map(u => [u.id, u.usedDraws]));
    expect(used[ids.notYet]).toBe(1);
    expect(used[ids.filledFromOne]).toBe(0);
    expect(used[ids.hasBonus]).toBe(-5);
  });
});
