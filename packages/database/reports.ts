import { and, desc, eq, gt, inArray, isNull, lte, ne, or, sql } from "drizzle-orm";
import { db } from "./index";
import { maybeTransaction, type DrizzleClient } from "./decorators";
import { MESSAGE_DAYS, REPORT_DAYS, REPORTS_PER_DAY, type ReportReason } from "./reportRules";
import { cardDrawHistory, cards, userCards } from "./schemas/cards";
import { giftMessages, reportDecisions, reports, type Gift } from "./schemas/reports";
import { linkedAccounts, userBlocks, userProfiles, users } from "./schemas/users";
import { isBlocked } from "./blocks";
import { saveNotice } from "./notifications";
import { chatMessages } from "./schemas/chat";
import { UsersDB } from "./users";

const PAGE = 50;
export type Decision = { action: 'ignore' } | { action: 'mute'; days: number } | { action: 'ban'; reason: string };

export class MessagesDB {
  // null = it goes without the message: the sender is silenced, the other one doesn't take messages, or one blocked the other
  static save = maybeTransaction('saveGiftMessage', async (client, fromUserId: number, toUserId: number, text: string, gift: Gift): Promise<number | null> => {
    const { rows } = await client.execute<{ id: number }>(sql`
      INSERT INTO gift_messages ("fromUserId", "toUserId", text, gift)
      SELECT f.id, t.id, ${text}, ${JSON.stringify(gift)}::jsonb FROM users f, users t
      WHERE f.id = ${fromUserId} AND t.id = ${toUserId} AND f.id <> t.id AND t."receiveMessages"
        AND (f."mutedUntil" IS NULL OR f."mutedUntil" <= now()) AND NOT ${isBlocked(fromUserId, toUserId)}
      RETURNING id`);
    return rows[0]?.id ?? null;
  })

  // only what was sent to this player
  static async received(userId: number, ids: number[]): Promise<Array<{ id: number; text: string; reported: boolean }>> {
    if (!ids.length) return [];
    return await db.select({ id: giftMessages.id, text: giftMessages.text, reported: sql<boolean>`EXISTS (SELECT 1 FROM reports r WHERE r."messageId" = gift_messages.id AND r."reporterId" = ${userId})` })
      .from(giftMessages).where(and(eq(giftMessages.toUserId, userId), inArray(giftMessages.id, ids)));
  }
}

async function reportsToday(client: DrizzleClient, reporterId: number): Promise<number> {
  // the lock makes two at once count each other
  await client.select({ id: users.id }).from(users).where(eq(users.id, reporterId)).for('update');
  return client.$count(reports, and(eq(reports.reporterId, reporterId), gt(reports.createdAt, sql`now() - interval '1 day'`)));
}

type Reported = { reportedId: number; result: 'sent' | 'limit' };

export class ReportsDB {
  // with the id of whoever wrote the message, so they can be blocked even after too many reports. 'gone' = it isn't theirs to report, or doesn't exist anymore
  static create = maybeTransaction('createReport', async (client, reporterId: number, messageId: number, reason: ReportReason): Promise<Reported | 'gone'> => {
    const [message] = await client.select().from(giftMessages).where(and(eq(giftMessages.id, messageId), eq(giftMessages.toUserId, reporterId), ne(giftMessages.fromUserId, reporterId)));
    if (!message) return 'gone';
    if (await reportsToday(client, reporterId) >= REPORTS_PER_DAY) return { reportedId: message.fromUserId, result: 'limit' };
    await client.insert(reports).values({ reporterId, reportedId: message.fromUserId, messageId, text: message.text, reason }).onConflictDoNothing();
    return { reportedId: message.fromUserId, result: 'sent' };
  })

  // a player's page, without a message. what it said is copied, since they can change it. a second one while the first is open changes nothing
  static createAboutPlayer = maybeTransaction('createPlayerReport', async (client, reporterId: number, reportedId: number, reason: ReportReason): Promise<'sent' | 'limit' | 'gone'> => {
    const [seen] = await client.select({ name: users.displayName, bio: userProfiles.bio }).from(users).innerJoin(userProfiles, eq(userProfiles.userId, users.id)).where(and(eq(users.id, reportedId), ne(users.id, reporterId)));
    if (!seen) return 'gone';
    if (await reportsToday(client, reporterId) >= REPORTS_PER_DAY) return 'limit';
    const waiting = await client.$count(reports, and(eq(reports.reporterId, reporterId), eq(reports.reportedId, reportedId), isNull(reports.messageId), isNull(reports.chatMessageId), isNull(reports.decisionId)));
    if (!waiting) await client.insert(reports).values({ reporterId, reportedId, messageId: null, text: `Perfil: ${seen.name}. ${seen.bio}`, reason });
    return 'sent';
  })

  // a message of a room they can read. who wrote it comes from there
  static createAboutChat = maybeTransaction('createChatReport', async (client, reporterId: number, chatMessageId: number, reason: ReportReason): Promise<Reported | 'gone'> => {
    const [message] = await client.select().from(chatMessages).where(and(eq(chatMessages.id, chatMessageId), ne(chatMessages.userId, reporterId), isNull(chatMessages.hiddenAt), sql`public.chat_can_read(${reporterId}, ${chatMessages.roomId})`));
    if (!message) return 'gone';
    if (await reportsToday(client, reporterId) >= REPORTS_PER_DAY) return { reportedId: message.userId, result: 'limit' };
    await client.insert(reports).values({ reporterId, reportedId: message.userId, chatMessageId, text: message.text, reason }).onConflictDoNothing();
    return { reportedId: message.userId, result: 'sent' };
  })

  // what was said around the reported messages, up to 10 before and 10 after each, and nothing else of the conversation
  private static async chatAround(ids: number[]) {
    if (!ids.length) return [];
    const { rows } = await db.execute<{ id: number; room: string | null; isPrivate: boolean; userId: number; name: string; text: string; cards: string[]; at: string; hidden: boolean; about: number }>(sql`
      SELECT DISTINCT ON (near.id, about.id) near.id, cat.name AS room, r.kind = 'private' AS "isPrivate", near."userId", u."displayName" AS name, near.text, about.id AS about,
        ARRAY(SELECT c.name FROM cards c WHERE c.id = ANY(near.offers || near.wants)) AS cards, to_jsonb(near."createdAt") AS at, near."hiddenAt" IS NOT NULL AS hidden
      FROM chat_messages about JOIN chat_rooms r ON r.id = about."roomId" LEFT JOIN categories cat ON cat.id = r."categoryId"
      CROSS JOIN LATERAL ((SELECT * FROM chat_messages m WHERE m."roomId" = about."roomId" AND m.id <= about.id ORDER BY m.id DESC LIMIT 11)
        UNION (SELECT * FROM chat_messages m WHERE m."roomId" = about."roomId" AND m.id > about.id ORDER BY m.id LIMIT 10)) near
      JOIN users u ON u.id = near."userId" WHERE about.id IN ${ids} ORDER BY near.id, about.id`);
    return ids.map(id => {
      const messages = rows.filter(m => m.about === id);
      return { id, room: messages[0]?.room ?? null, isPrivate: messages[0]?.isPrivate ?? false, messages: messages.map(({ about, room, isPrivate, ...m }) => ({ ...m, reported: m.id === id })) };
    });
  }

  static async countOpen(): Promise<number> {
    const [row] = await db.select({ n: sql<number>`count(DISTINCT ${reports.reportedId})::int` }).from(reports).where(isNull(reports.decisionId));
    return row!.n;
  }

  // one row for each player, the last one reported first
  static async list({ open, limit, offset }: { open: boolean; limit: number; offset: number }) {
    const where = open ? isNull(reports.decisionId) : sql`${reports.decisionId} IS NOT NULL`;
    const at = sql<string>`max(${reports.createdAt})`;
    const [rows, [total]] = await Promise.all([
      db.select({ id: users.id, name: users.displayName, count: sql<number>`count(*)::int`, reason: sql<ReportReason>`mode() WITHIN GROUP (ORDER BY ${reports.reason})`, at: at.mapWith(reports.createdAt) })
        .from(reports).innerJoin(users, eq(users.id, reports.reportedId)).where(where).groupBy(users.id).orderBy(desc(at), desc(users.id)).limit(limit).offset(offset),
      db.select({ n: sql<number>`count(DISTINCT ${reports.reportedId})::int` }).from(reports).where(where),
    ]);
    return { rows, total: total!.n };
  }

  // what the staff sees about one player. messages are only the ones exchanged with who reported
  static async detail(userId: number, withId?: number) {
    const [user] = await db.select().from(users).where(eq(users.id, userId));
    if (!user) return null;
    const all = await db.select({
      id: reports.id, messageId: reports.messageId, chatMessageId: reports.chatMessageId, text: reports.text, reason: reports.reason, decisionId: reports.decisionId, at: reports.createdAt, reporterId: reports.reporterId, name: users.displayName,
    }).from(reports).innerJoin(users, eq(users.id, reports.reporterId)).where(eq(reports.reportedId, userId)).orderBy(desc(reports.id)).limit(200);
    const open = all.filter(r => r.decisionId === null);
    const shown = open.length ? open : all.filter(r => r.decisionId === all[0]!.decisionId);
    const reporterIds = [...new Set(shown.map(r => r.reporterId))];
    const other = shown.find(r => r.reporterId === withId) ?? shown[0];
    // the same text to others, in the 24 hours around it
    const near = other && sql`${giftMessages.createdAt} BETWEEN ${other.at.toISOString()}::timestamptz - interval '12 hours' AND ${other.at.toISOString()}::timestamptz + interval '12 hours'`;

    const [talk, same, before, platforms, [drawn], [owned], [sent], blockedBy, history] = await Promise.all([
      other ? db.select().from(giftMessages).where(or(
        and(eq(giftMessages.fromUserId, userId), eq(giftMessages.toUserId, other.reporterId)),
        and(eq(giftMessages.fromUserId, other.reporterId), eq(giftMessages.toUserId, userId)))).orderBy(desc(giftMessages.id)).limit(PAGE) : [],
      other ? db.select({ id: users.id, name: users.displayName, at: sql`max(${giftMessages.createdAt})`.mapWith(giftMessages.createdAt) }).from(giftMessages).innerJoin(users, eq(users.id, giftMessages.toUserId))
        .where(and(eq(giftMessages.fromUserId, userId), ne(giftMessages.toUserId, other.reporterId), sql`lower(${giftMessages.text}) = lower(${other.text})`, near)).groupBy(users.id).orderBy(desc(sql`max(${giftMessages.createdAt})`)).limit(PAGE) : [],
      reporterIds.length ? db.select({ id: reports.reporterId, total: sql<number>`count(*)::int`, accepted: sql<number>`count(*) FILTER (WHERE ${reportDecisions.action} <> 'ignore')::int` })
        .from(reports).innerJoin(reportDecisions, eq(reportDecisions.id, reports.decisionId))
        .where(and(inArray(reports.reporterId, reporterIds), shown[0]!.decisionId === null ? undefined : ne(reports.decisionId, shown[0]!.decisionId))).groupBy(reports.reporterId) : [],
      db.selectDistinct({ platform: linkedAccounts.platform }).from(linkedAccounts).where(eq(linkedAccounts.userId, userId)),
      db.select({ at: sql`max(${cardDrawHistory.drawnAt})`.mapWith(cardDrawHistory.drawnAt) }).from(cardDrawHistory).where(eq(cardDrawHistory.userId, userId)),
      db.select({ n: sql<number>`coalesce(sum(${userCards.count}), 0)::int` }).from(userCards).where(eq(userCards.userId, userId)),
      db.select({ messages: sql<number>`count(*)::int`, people: sql<number>`count(DISTINCT ${giftMessages.toUserId})::int` }).from(giftMessages)
        .where(and(eq(giftMessages.fromUserId, userId), gt(giftMessages.createdAt, sql`now() - interval '7 days'`))),
      db.$count(userBlocks, eq(userBlocks.blockedId, userId)),
      db.select({ id: reportDecisions.id, action: reportDecisions.action, days: reportDecisions.days, by: reportDecisions.decidedBy, at: reportDecisions.createdAt }).from(reportDecisions)
        .where(eq(reportDecisions.userId, userId)).orderBy(desc(reportDecisions.id)).limit(PAGE),
    ]);

    const cardIds = [...new Set(talk.flatMap(m => ('cards' in m.gift ? m.gift.cards.map(([id]) => id) : [])))];
    const names = new Map(cardIds.length ? (await db.select({ id: cards.id, name: cards.name }).from(cards).where(inArray(cards.id, cardIds))).map(c => [c.id, c.name]) : []);
    const chats = await ReportsDB.chatAround([...new Set(shown.flatMap(r => r.chatMessageId ?? []))].slice(0, 10));
    const mine = shown.filter(r => r.reporterId === other?.reporterId);
    // a message that was already deleted is still in the report
    const lost = mine.filter(r => !r.chatMessageId && !talk.some(m => m.id === r.messageId)).map(r => ({ id: -r.id, text: r.text, at: r.at, theirs: false, reported: true, coins: null, cards: [] }));
    return {
      user: { id: user.id, name: user.displayName, avatarUrl: user.avatarUrl, ownPhoto: user.ownPhoto, isBanned: user.isBanned, bannedAt: user.bannedAt, mutedUntil: user.mutedUntil && user.mutedUntil > new Date() ? user.mutedUntil : null },
      isOpen: open.length > 0,
      newest: shown[0]?.id ?? 0,
      reporters: reporterIds.map(id => {
        const r = shown.find(x => x.reporterId === id)!;
        const past = before.find(b => b.id === id);
        return { id, name: r.name, reason: r.reason, before: past?.total ?? 0, accepted: past?.accepted ?? 0 };
      }),
      other: other ? { id: other.reporterId, name: other.name } : null,
      talk: [...lost, ...talk.reverse().map(({ id, text, gift, createdAt, fromUserId }) => ({
        id, text, at: createdAt, theirs: fromUserId !== userId, reported: mine.some(r => r.messageId === id),
        coins: 'coins' in gift ? gift.coins : null, cards: 'cards' in gift ? gift.cards.map(([cardId, count]) => ({ name: names.get(cardId) ?? `card ${cardId}`, count })) : [],
      }))],
      chats,
      same,
      about: { createdAt: user.createdAt, platforms: platforms.map(p => p.platform), drawnAt: drawn?.at ?? null, cards: owned!.n, coins: user.coins, ...sent!, blockedBy },
      history: history.map(h => ({ ...h, reasons: [...new Set(all.filter(r => r.decisionId === h.id).map(r => r.reason))] })),
    };
  }

  // answers everything open about them up to `upTo`, the newest one the staff saw. false = someone else was faster
  static decide = maybeTransaction('decideReports', async (client, userId: number, decision: Decision, upTo: number, decidedBy: string): Promise<boolean> => {
    await client.select({ id: users.id }).from(users).where(eq(users.id, userId)).for('update');
    const open = and(eq(reports.reportedId, userId), isNull(reports.decisionId), lte(reports.id, upTo));
    if (!(await client.$count(reports, open))) return false;
    const days = decision.action === 'mute' ? decision.days : null;
    const [made] = await client.insert(reportDecisions).values({ userId, action: decision.action, days, decidedBy }).returning({ id: reportDecisions.id });
    const answered = await client.update(reports).set({ decisionId: made!.id }).where(open).returning({ id: reports.reporterId });
    for (const id of new Set(answered.map(r => r.id))) await saveNotice(client, id, { kind: decision.action === 'ignore' ? 'reportDismissed' : 'reportUpheld', by: userId });
    // a shorter one doesn't cut a longer one
    if (decision.action === 'mute') await client.update(users).set({ mutedUntil: sql`greatest(${users.mutedUntil}, now() + make_interval(days => ${days}))` }).where(eq(users.id, userId));
    if (decision.action === 'ban') {
      await UsersDB.setBannedWithClient(client, userId, true, decision.reason);
      // everyone still reads the public rooms
      await client.update(chatMessages).set({ hiddenAt: sql`now()` }).where(and(eq(chatMessages.userId, userId), isNull(chatMessages.hiddenAt), sql`${chatMessages.roomId} IN (SELECT id FROM chat_rooms WHERE kind <> 'private')`));
    }
    return true;
  })

  static unmute = maybeTransaction('unmuteUser', async (client, userId: number) => {
    await client.update(users).set({ mutedUntil: null }).where(eq(users.id, userId));
  })

  static purge = maybeTransaction('purgeReports', async (client) => {
    await client.delete(giftMessages).where(sql`${giftMessages.createdAt} < now() - make_interval(days => ${MESSAGE_DAYS})
      AND NOT EXISTS (SELECT 1 FROM reports r WHERE r."messageId" = gift_messages.id AND r."decisionId" IS NULL)`);
    await client.delete(reports).where(sql`${reports.decisionId} IN (SELECT d.id FROM report_decisions d WHERE d."createdAt" < now() - make_interval(days => ${REPORT_DAYS}))`);
  })
}
