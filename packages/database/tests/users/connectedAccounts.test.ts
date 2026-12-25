import { test, expect, describe, beforeEach, afterEach } from "bun:test";
import { TestFixtures } from "@girae/tests";
import { eq } from "drizzle-orm";
import { db } from "../../index";
import { users } from "../../schemas/users";
import { auditLogs } from "../../schemas/audit";
import { UsersDB } from "../../users";
import { MAX_CONNECTED_ACCOUNTS } from "../../constants";

describe("connected accounts", () => {
  let fx: TestFixtures;
  beforeEach(() => { fx = new TestFixtures(); });
  afterEach(() => fx.cleanup());

  const account = async (values: Partial<typeof users.$inferInsert> = {}) => {
    const { id } = await fx.user({ displayName: "Test Connected" });
    await db.update(users).set({ maxDraws: 24, usedDraws: 0, ...values }).where(eq(users.id, id));
    return id;
  };
  const accounts = (n: number) => Array.fromAsync({ length: n }, () => account());
  const drawsLeft = async (id: number) => { const u = (await UsersDB.getUserById(id))!; return u.maxDraws - u.usedDraws; };
  const idsWith = async (id: number) => (await UsersDB.getConnectedAccounts(id)).map(a => a.id);

  test("connecting is mutual, and joins the group the other one is in", async () => {
    const [a, b, c] = await accounts(3) as [number, number, number];
    expect(await idsWith(a)).toEqual([a]);
    expect(await UsersDB.connectAccounts(a, b)).toBe("ok");
    expect(await UsersDB.connectAccounts(c, b)).toBe("ok");
    for (const id of [a, b, c]) expect(await idsWith(id)).toEqual([a, b, c]);
    expect(await UsersDB.connectAccounts(a, c)).toBe("already");
  });

  test("stops at the limit, even when everyone is accepted at the same time", async () => {
    const ids = await accounts(MAX_CONNECTED_ACCOUNTS + 2);
    const results = await Promise.all(ids.slice(1).map(id => UsersDB.connectAccounts(ids[0]!, id)));
    expect(results.filter(r => r === "ok").length).toBe(MAX_CONNECTED_ACCOUNTS - 1);
    expect(results.filter(r => r === "full").length).toBe(2);
    expect((await idsWith(ids[0]!)).length).toBe(MAX_CONNECTED_ACCOUNTS);
  });

  test("an account can't be in two groups, but can move after leaving", async () => {
    const [a, b, c, d] = await accounts(4) as [number, number, number, number];
    await UsersDB.connectAccounts(a, b);
    await UsersDB.connectAccounts(c, d);
    expect(await UsersDB.connectAccounts(a, c)).toBe("elsewhere");

    // d is left alone in its group, which doesn't count as being in one
    expect(await UsersDB.disconnectAccount(d, c)).toBe(true);
    expect(await UsersDB.connectAccounts(a, d)).toBe("ok");
    expect(await UsersDB.connectAccounts(a, c)).toBe("ok");
    expect(await idsWith(a)).toEqual([a, b, c, d]);
  });

  test("only someone in the group can disconnect an account", async () => {
    const [a, b, stranger] = await accounts(3) as [number, number, number];
    await UsersDB.connectAccounts(a, b);
    expect(await UsersDB.disconnectAccount(stranger, b)).toBe(false);
    expect(await idsWith(a)).toEqual([a, b]);
    expect(await UsersDB.disconnectAccount(b, b)).toBe(true);
    expect(await idsWith(a)).toEqual([a]);
  });

  test("leaving is remembered by both sides, and only with who was there at the time", async () => {
    const [a, b, c, later] = await accounts(4) as [number, number, number, number];
    await UsersDB.connectAccounts(a, b);
    await UsersDB.connectAccounts(a, c);
    expect(await UsersDB.getPastConnections(a)).toEqual([]);

    await UsersDB.disconnectAccount(a, b);
    await UsersDB.connectAccounts(a, later);
    expect(await UsersDB.getPastConnections(b)).toEqual([a, c]);
    expect(await UsersDB.getPastConnections(a)).toEqual([b]);
    expect(await UsersDB.getPastConnections(later)).toEqual([]);

    // coming back and leaving again doesn't repeat it
    await UsersDB.connectAccounts(a, b);
    await UsersDB.disconnectAccount(b, b);
    expect(await UsersDB.getPastConnections(b)).toEqual([a, c, later]);
  });

  test("merging an account keeps who it is and was connected to", async () => {
    const [main, merged, past, current] = await accounts(4) as [number, number, number, number];
    fx.onCleanup(async () => { await db.delete(auditLogs).where(eq(auditLogs.actorUserId, main)); });
    await UsersDB.connectAccounts(merged, past);
    await UsersDB.disconnectAccount(merged, past);
    await UsersDB.connectAccounts(merged, main);
    await UsersDB.disconnectAccount(merged, main);
    await UsersDB.connectAccounts(merged, current);

    await UsersDB.mergeUsers(main, merged);
    expect(await UsersDB.getPastConnections(main)).toEqual([past, current]);
    expect(await UsersDB.getPastConnections(past)).toEqual([main]);
    expect(await UsersDB.getPastConnections(current)).toEqual([main]);
  });

  test("collecting takes every draw from the others, extras included, and skips banned accounts", async () => {
    const me = await account({ usedDraws: 20 });
    const full = await account();
    const withExtras = await account({ usedDraws: -10 });
    const empty = await account({ usedDraws: 24 });
    const banned = await account({ isBanned: true });
    for (const id of [full, withExtras, empty, banned]) await UsersDB.connectAccounts(me, id);

    expect(await UsersDB.collectDraws(me)).toEqual({ collected: 58, from: 2, left: 62 });
    expect(await drawsLeft(me)).toBe(62);
    expect([await drawsLeft(full), await drawsLeft(withExtras), await drawsLeft(empty), await drawsLeft(banned)]).toEqual([0, 0, 0, 24]);
  });

  test("two accounts collecting at once don't create or lose draws", async () => {
    const [a, b, c] = await accounts(3) as [number, number, number];
    await UsersDB.connectAccounts(a, b);
    await UsersDB.connectAccounts(a, c);
    await Promise.all([UsersDB.collectDraws(a), UsersDB.collectDraws(b), UsersDB.collectDraws(c)]);
    expect(await drawsLeft(a) + await drawsLeft(b) + await drawsLeft(c)).toBe(72);
  });

  test("an account that isn't connected collects nothing", async () => {
    const [a, stranger] = await accounts(2) as [number, number];
    expect(await UsersDB.collectDraws(a)).toEqual({ collected: 0, from: 0, left: 24 });
    expect(await drawsLeft(stranger)).toBe(24);
  });
});
