import { and, desc, eq, ilike, inArray, or, sql, type SQLWrapper } from "drizzle-orm";
import { db } from "./index";
import { maybeTransaction, type DrizzleClient } from "./decorators";
import { tradeOffers } from "./schemas/tradeMarket";
import { userBlocks, users } from "./schemas/users";
import { cancelOffers } from "./tradeCleanup";

// only schemas and tradeCleanup here: users.ts imports this file

// whoever of the two did it
export const isBlocked = (a: SQLWrapper | number, b: SQLWrapper | number) => sql`EXISTS (SELECT 1 FROM user_blocks ub
  WHERE (ub."blockerId" = ${a} AND ub."blockedId" = ${b}) OR (ub."blockerId" = ${b} AND ub."blockedId" = ${a}))`;

export const blockedBetween = async (client: DrizzleClient, a: number, b: number): Promise<boolean> =>
  (await client.execute<{ blocked: boolean }>(sql`SELECT ${isBlocked(a, b)} AS blocked`)).rows[0]!.blocked;

export class BlocksDB {
  static areBlocked = maybeTransaction('areBlocked', blockedBetween)

  // false = already blocked, or there is no such player
  static block = maybeTransaction('blockUser', async (client, blockerId: number, blockedId: number): Promise<boolean> => {
    if (blockerId === blockedId) return false;
    // whoever sends an offer locks their own row, so one sent meanwhile is either seen here or refused there
    const both = await client.select({ id: users.id }).from(users).where(inArray(users.id, [blockerId, blockedId])).orderBy(users.id).for('update');
    if (both.length < 2) return false;
    const made = await client.insert(userBlocks).values({ blockerId, blockedId }).onConflictDoNothing().returning({ id: userBlocks.blockedId });
    await cancelOffers(client, or(
      and(eq(tradeOffers.fromUserId, blockerId), eq(tradeOffers.toUserId, blockedId)),
      and(eq(tradeOffers.fromUserId, blockedId), eq(tradeOffers.toUserId, blockerId)))!);
    // nothing they wrote shows anymore, so it can't count as new either
    await client.execute(sql`UPDATE chat_members m SET unread = 0 FROM chat_members o WHERE o."roomId" = m."roomId" AND m.unread > 0
      AND ((m."userId" = ${blockerId} AND o."userId" = ${blockedId}) OR (m."userId" = ${blockedId} AND o."userId" = ${blockerId}))`);
    return made.length > 0;
  })

  static unblock = maybeTransaction('unblockUser', async (client, blockerId: number, blockedId: number): Promise<boolean> =>
    (await client.delete(userBlocks).where(and(eq(userBlocks.blockerId, blockerId), eq(userBlocks.blockedId, blockedId))).returning({ id: userBlocks.blockedId })).length > 0)

  // the ones this player blocked. nobody can ask who blocked them
  static list = maybeTransaction('listBlocked', async (client, blockerId: number, { limit, offset, query }: { limit: number; offset: number; query?: string }) => {
    const where = and(eq(userBlocks.blockerId, blockerId), query ? ilike(users.displayName, `%${query.replace(/[\\%_]/g, '\\$&')}%`) : undefined);
    const rows = await client.select({ id: users.id, name: users.displayName, avatarUrl: users.avatarUrl, at: userBlocks.createdAt })
      .from(userBlocks).innerJoin(users, eq(users.id, userBlocks.blockedId)).where(where).orderBy(desc(userBlocks.createdAt), desc(users.id)).limit(limit).offset(offset);
    const [counted] = await client.select({ total: sql<number>`count(*)::int` }).from(userBlocks).innerJoin(users, eq(users.id, userBlocks.blockedId)).where(where);
    return { rows, total: counted!.total };
  })

  static count = (blockerId: number) => db.$count(userBlocks, eq(userBlocks.blockerId, blockerId));
}

// two accounts becoming one. the secondary's own rows go away with it
export async function mergeBlocks(client: DrizzleClient, mainUserId: number, secondaryUserId: number) {
  await client.execute(sql`INSERT INTO user_blocks ("blockerId", "blockedId", "createdAt")
    SELECT ${mainUserId}::int, "blockedId", "createdAt" FROM user_blocks WHERE "blockerId" = ${secondaryUserId} AND "blockedId" <> ${mainUserId}
    UNION ALL SELECT "blockerId", ${mainUserId}::int, "createdAt" FROM user_blocks WHERE "blockedId" = ${secondaryUserId} AND "blockerId" <> ${mainUserId}
    ON CONFLICT DO NOTHING`);
  await client.delete(userBlocks).where(and(inArray(userBlocks.blockerId, [mainUserId, secondaryUserId]), inArray(userBlocks.blockedId, [mainUserId, secondaryUserId])));
}
