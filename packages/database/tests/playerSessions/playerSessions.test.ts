import { test, expect, describe, beforeEach, afterEach } from "bun:test";
import { createHash } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { TestFixtures, caught } from "@girae/tests";
import { db } from "../../index";
import { PLAYER_SESSION_DAYS } from "../../constants";
import { PlayerSessionsDB } from "../../playerSessions";
import { auditLogs } from "../../schemas/audit";
import { linkedAccounts, playerSessions, userProfiles, users } from "../../schemas/users";
import { UsersDB, type Platform } from "../../users";

const hashOf = (token: string) => createHash("sha256").update(token).digest("hex");
const expire = (token: string) => db.update(playerSessions).set({ expiresAt: sql`now() - interval '1 second'` }).where(eq(playerSessions.tokenHash, hashOf(token)));
const stored = (token: string) => db.select().from(playerSessions).where(eq(playerSessions.tokenHash, hashOf(token))).then((rows) => rows[0]);

describe("PlayerSessionsDB", () => {
  let fx: TestFixtures;
  beforeEach(() => { fx = new TestFixtures() });
  afterEach(() => fx.cleanup());

  const player = (platform: Platform) => fx.user({ displayName: "Test Player Session", platform });
  const login = async (who: { platform: Platform; platformId: string }) => (await PlayerSessionsDB.create(who.platform, who.platformId))!;
  const userOf = async (token: string) => (await PlayerSessionsDB.resolve(token))?.user.id;

  // a merge writes audit rows, and an unlink makes an account the fixtures don't know
  function cleanUpMerge(...ids: number[]) {
    fx.onCleanup(async () => {
      for (const id of ids) await db.delete(auditLogs).where(eq(auditLogs.actorUserId, id));
    });
  }
  function cleanUpSplit(id: number) {
    fx.onCleanup(async () => {
      await db.delete(userProfiles).where(eq(userProfiles.userId, id));
      await db.delete(linkedAccounts).where(eq(linkedAccounts.userId, id));
      await db.delete(users).where(eq(users.id, id));
    });
  }

  for (const platform of ["telegram", "discord"] as const) {
    test(`resolves to the ${platform} identity that logged in`, async () => {
      const who = await player(platform);
      expect(await PlayerSessionsDB.resolve(await login(who))).toMatchObject({ user: { id: who.id }, platform, platformId: who.platformId });
    });
  }

  test("an identity that never played gets no session and no account", async () => {
    const id = `test-never-played-${Bun.randomUUIDv7()}`;
    expect(await PlayerSessionsDB.create("discord", id)).toBeNull();
    expect(await UsersDB.getUserByPlatformAccount("discord", id)).toBeUndefined();
  });

  test("the same id on two platforms is two players", async () => {
    const platformId = `test-same-id-${Bun.randomUUIDv7()}`;
    const tg = await fx.user({ displayName: "Test Session Tg", platform: "telegram", platformId });
    const dc = await fx.user({ displayName: "Test Session Dc", platform: "discord", platformId });
    expect(await userOf(await login(tg))).toBe(tg.id);
    expect(await userOf(await login(dc))).toBe(dc.id);
  });

  test("a discord id past 2^53 stays exact", async () => {
    const platformId = String(9_100_000_000_000_000_001n + BigInt(Math.floor(Math.random() * 1e12)));
    const who = await fx.user({ displayName: "Test Session Snowflake", platform: "discord", platformId });
    expect((await PlayerSessionsDB.resolve(await login(who)))!.platformId).toBe(platformId);
  });

  test("only the hash is kept, for a fixed number of days", async () => {
    const token = await login(await player("discord"));
    const row = (await stored(token))!;
    expect(row.tokenHash).not.toContain(token);
    expect(row.expiresAt.getTime() - row.createdAt.getTime()).toBeGreaterThan((PLAYER_SESSION_DAYS - 0.1) * 86_400_000);
    expect(row.expiresAt.getTime() - row.createdAt.getTime()).toBeLessThan((PLAYER_SESSION_DAYS + 0.1) * 86_400_000);
    await PlayerSessionsDB.resolve(token);
    expect((await stored(token))!.expiresAt).toEqual(row.expiresAt);
    const refused = await caught(db.insert(playerSessions).values({ tokenHash: token, linkedAccountId: row.linkedAccountId, expiresAt: row.expiresAt }).execute());
    expect(refused).toBeDefined();
  });

  test("an unknown token, or a hash used as one, is nobody", async () => {
    const token = await login(await player("discord"));
    for (const wrong of ["", "nope", hashOf(token)]) expect(await PlayerSessionsDB.resolve(wrong)).toBeNull();
  });

  test("an expired one is nobody, and deleteExpired takes only those", async () => {
    const who = await player("discord");
    const [old, fresh] = [await login(who), await login(who)];
    await expire(old);
    expect(await PlayerSessionsDB.resolve(old)).toBeNull();
    await PlayerSessionsDB.deleteExpired();
    expect(await stored(old)).toBeUndefined();
    expect(await userOf(fresh)).toBe(who.id);
  });

  test("a ban shows on the next request", async () => {
    const who = await player("discord");
    const token = await login(who);
    await UsersDB.setBanned(who.id, true);
    expect((await PlayerSessionsDB.resolve(token))!.user.isBanned).toBe(true);
  });

  test("end takes that session only", async () => {
    const who = await player("discord");
    const [one, two] = [await login(who), await login(who)];
    await PlayerSessionsDB.end(one);
    expect(await PlayerSessionsDB.resolve(one)).toBeNull();
    expect(await userOf(two)).toBe(who.id);
  });

  test("endAll takes every identity of the account and nobody else's", async () => {
    const [main, second, other] = [await player("telegram"), await player("discord"), await player("discord")];
    cleanUpMerge(main.id);
    const tokens = [await login(main), await login(second)];
    const others = await login(other);
    await UsersDB.mergeUsers(main.id, second.id);
    await PlayerSessionsDB.endAll(main.id);
    for (const token of tokens) expect(await PlayerSessionsDB.resolve(token)).toBeNull();
    expect(await userOf(others)).toBe(other.id);
  });

  for (const [mainOn, secondOn] of [["telegram", "discord"], ["discord", "telegram"], ["telegram", "telegram"]] as const) {
    test(`follows /link and /unlink, ${secondOn} into ${mainOn}`, async () => {
      const [main, second, staff] = [await player(mainOn), await player(secondOn), await player("none")];
      cleanUpMerge(main.id, staff.id);
      const [ofMain, ofSecond] = [await login(main), await login(second)];
      expect(await UsersDB.mergeUsers(main.id, second.id)).toBe("ok");
      expect(await userOf(ofSecond)).toBe(main.id);
      expect((await PlayerSessionsDB.resolve(ofSecond))!.platformId).toBe(second.platformId);

      const undone = await UsersDB.undoLastMergeForUser(main.id, staff.id);
      if (!undone.ok) throw new Error(undone.reason);
      cleanUpSplit(undone.newSecondaryUserId);
      expect(await userOf(ofSecond)).toBe(undone.newSecondaryUserId);
      expect(await userOf(ofMain)).toBe(main.id);
    });
  }

  test("follows /unlink from before the update", async () => {
    const [main, second] = [await player("telegram"), await player("discord")];
    cleanUpMerge(main.id);
    const token = await login(second);
    await UsersDB.mergeUsers(main.id, second.id);
    const split = await UsersDB.unlinkAllExcept("telegram", main.platformId);
    if (!split.ok) throw new Error(split.reason);
    cleanUpSplit(split.separatedAccounts[0]!.newUserId);
    expect(await userOf(token)).toBe(split.separatedAccounts[0]!.newUserId);
  });

  test("logins racing a /link all end on the main account", async () => {
    for (let round = 0; round < 15; round++) {
      const [main, second] = [await player("telegram"), await player("discord")];
      cleanUpMerge(main.id);
      const [merged, ...tokens] = await Promise.all([UsersDB.mergeUsers(main.id, second.id), login(second), login(second), login(second)]);
      expect(merged).toBe("ok");
      for (const token of tokens) expect(await userOf(token)).toBe(main.id);
    }
  }, 20000);

  test("deleting the identity deletes its sessions", async () => {
    const who = await player("discord");
    const token = await login(who);
    await db.delete(linkedAccounts).where(eq(linkedAccounts.userId, who.id));
    expect(await stored(token)).toBeUndefined();
  });
});
