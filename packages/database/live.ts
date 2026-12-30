import { createHash, randomBytes } from "node:crypto";
import { lte, sql } from "drizzle-orm";
import { maybeTransaction } from "./decorators";
import { liveConnections, liveTickets } from "./schemas/notifications";
import { SettingsDB } from "./settings";
import type { Platform } from "./users";

export const LIVE_TICKET_SECONDS = 30;
// enough for a page that reconnects a lot, and too few to fill a table with
const MAX_TICKETS = 10;

const hashOf = (token: string) => createHash('sha256').update(token).digest('hex');

// a session belongs to one identity, so with it the other two only have to agree. false = too many at once, or the login just ended
const insertTicket = maybeTransaction('createLiveTicket', async (client, platform: Platform, platformId: string, sessionHash: string | null, tokenHash: string): Promise<boolean> => {
  const { rows } = await client.execute(sql`
    WITH account AS (
      SELECT id FROM linked_accounts WHERE platform = ${platform} AND "platformId" = ${platformId}
      AND (${sessionHash}::text IS NULL OR id = (SELECT "linkedAccountId" FROM player_sessions WHERE "tokenHash" = ${sessionHash}))
    ), old AS (
      DELETE FROM live_tickets WHERE "linkedAccountId" = (SELECT id FROM account) AND "expiresAt" <= now()
    )
    INSERT INTO live_tickets ("tokenHash", "linkedAccountId", "sessionHash", "expiresAt")
    SELECT ${tokenHash}, id, ${sessionHash}, now() + make_interval(secs => ${LIVE_TICKET_SECONDS}) FROM account
    WHERE (SELECT count(*) FROM live_tickets t WHERE t."linkedAccountId" = account.id AND t."expiresAt" > now()) < ${MAX_TICKETS}
    RETURNING 1`);
  return rows.length > 0;
})

export class LiveDB {
  static isEnabled = async (): Promise<boolean> => (await SettingsDB.getState()).enableLive;

  // only for a player resolvePlayer just proved. the transaction only gets hashes: inside a workflow DBOS would save what it takes
  static async createTicket(player: { platform: Platform; platformId: string }, sessionToken?: string | null): Promise<string | null> {
    const token = randomBytes(32).toString('base64url');
    return await insertTicket(player.platform, player.platformId, sessionToken ? hashOf(sessionToken) : null, hashOf(token)) ? token : null;
  }

  static purge = maybeTransaction('purgeLive', async (client) => {
    await client.delete(liveTickets).where(lte(liveTickets.expiresAt, sql`now()`));
    await client.delete(liveConnections).where(lte(liveConnections.expiresAt, sql`now()`));
  })
}
