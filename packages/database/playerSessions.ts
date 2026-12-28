import { createHash, randomBytes } from "node:crypto";
import { and, eq, inArray, sql } from "drizzle-orm";
import { db } from "./index";
import { maybeTransaction } from "./decorators";
import { PLAYER_SESSION_DAYS } from "./constants";
import { linkedAccounts, playerSessions, users } from "./schemas/users";
import type { Platform } from "./users";

export type PlayerSession = { user: typeof users.$inferSelect; platform: Platform; platformId: string };

const hashOf = (token: string) => createHash("sha256").update(token).digest("hex");

// insert-select, so the identity can't change between finding it and using it. false = it never played
const insertSession = maybeTransaction('createPlayerSession', async (client, platform: Platform, platformId: string, tokenHash: string): Promise<boolean> => {
  const { rows } = await client.execute(sql`
    INSERT INTO player_sessions ("tokenHash", "linkedAccountId", "expiresAt")
    SELECT ${tokenHash}, id, now() + make_interval(days => ${PLAYER_SESSION_DAYS})
    FROM linked_accounts WHERE platform = ${platform} AND "platformId" = ${platformId}
    RETURNING 1`);
  return rows.length > 0;
})

const deleteSession = maybeTransaction('endPlayerSession', async (client, tokenHash: string) => {
  await client.delete(playerSessions).where(eq(playerSessions.tokenHash, tokenHash));
})

export class PlayerSessionsDB {
  // only call it with an identity a provider just proved. null = it never played, and logging in doesn't create accounts.
  // the transactions only get the hash: inside a workflow DBOS would save their arguments and results
  static async create(platform: Platform, platformId: string): Promise<string | null> {
    const token = randomBytes(32).toString("base64url");
    return await insertSession(platform, platformId, hashOf(token)) ? token : null;
  }

  // never cached, so a ban, /link or /unlink counts on the next request. banned players resolve too: the caller refuses them
  static async resolve(token: string): Promise<PlayerSession | null> {
    const [row] = await db
      .select({ user: users, platform: linkedAccounts.platform, platformId: linkedAccounts.platformId })
      .from(playerSessions)
      .innerJoin(linkedAccounts, eq(linkedAccounts.id, playerSessions.linkedAccountId))
      .innerJoin(users, eq(users.id, linkedAccounts.userId))
      .where(and(eq(playerSessions.tokenHash, hashOf(token)), sql`${playerSessions.expiresAt} > now()`))
      .limit(1);
    return row ? { ...row, platform: row.platform as Platform } : null;
  }

  static async end(token: string): Promise<void> {
    await deleteSession(hashOf(token));
  }

  // every identity of the account, not only the one that asked
  static endAll = maybeTransaction('endAllPlayerSessions', async (client, userId: number) => {
    const identities = client.select({ id: linkedAccounts.id }).from(linkedAccounts).where(eq(linkedAccounts.userId, userId));
    await client.delete(playerSessions).where(inArray(playerSessions.linkedAccountId, identities));
  })

  static deleteExpired = maybeTransaction('deleteExpiredPlayerSessions', async (client) => {
    await client.delete(playerSessions).where(sql`${playerSessions.expiresAt} <= now()`);
  })
}
