import { and, desc, eq, inArray, isNull, lt, sql } from "drizzle-orm";
import { db } from "./index";
import { maybeTransaction } from "./decorators";
import { CHAT_DAYS } from "./chatRules";
import { categories } from "./schemas/cards";
import { chatMembers, chatMessages, chatRooms } from "./schemas/chat";
import { users } from "./schemas/users";

// reading the chat, and what the staff does. sending is live.say, in the migration that made these tables

type Card = { id: number; name: string; imageUrl: string | null };
// as live.say gives it to the pages too
export type ChatMessage = {
  id: number; room: number; ref: string; text: string; at: string;
  by: { id: number; displayName: string; handle: string | null; face: string | null };
  offers: Card[]; wants: Card[];
};
export type ChatRoom = { id: number; categoryId: number | null; name: string | null; isEvent: boolean };
export type Conversation = { id: number; unread: number; mine: boolean; text: string; cards: number; at: string; other: ChatMessage['by'] };
// conversations opened and never used. they go away at night
const MAX_EMPTY = 30;

type Page = { limit: number; offset: number };

const canRead = (userId: number, roomId: number) => sql`public.chat_can_read(${userId}, ${roomId})`;

export class ChatDB {
  // makes the ones that are missing: a category is created in the bot, which knows nothing about this
  static rooms = maybeTransaction('listChatRooms', async (client): Promise<ChatRoom[]> => {
    await client.execute(sql`INSERT INTO chat_rooms (kind, "categoryId")
      SELECT * FROM (SELECT 'category', c.id FROM categories c WHERE NOT c."isHidden" UNION ALL SELECT 'everyone', NULL::int) x(kind, category)
      WHERE NOT EXISTS (SELECT 1 FROM chat_rooms r WHERE r.kind = x.kind AND r."categoryId" IS NOT DISTINCT FROM x.category) ON CONFLICT DO NOTHING`);
    return await client.select({ id: chatRooms.id, categoryId: chatRooms.categoryId, name: categories.name, isEvent: sql<boolean>`${categories.eventStartsAt} IS NOT NULL` })
      .from(chatRooms).leftJoin(categories, eq(categories.id, chatRooms.categoryId)).where(sql`public.chat_is_public(${chatRooms.id})`)
      .orderBy(sql`${chatRooms.categoryId} IS NOT NULL`, sql`${categories.eventStartsAt} IS NULL`, categories.id);
  })

  // the conversation with this player, made when there was none. null: they can't be written to, and never why
  static open = maybeTransaction('openConversation', async (client, userId: number, otherId: number): Promise<number | null> => {
    // both, in order, so two people opening the same one at once get the same one
    const both = await client.select({ id: users.id }).from(users).where(inArray(users.id, [userId, otherId])).orderBy(users.id).for('update');
    if (both.length < 2) return null;
    // two when /link joined someone who had one in each account
    const { rows: [found] } = await client.execute<{ id: number }>(sql`SELECT r.id FROM chat_rooms r
      JOIN chat_members a ON a."roomId" = r.id AND a."userId" = ${userId} JOIN chat_members b ON b."roomId" = r.id AND b."userId" = ${otherId}
      WHERE r.kind = 'private' ORDER BY r."startedAt" DESC NULLS LAST, r.id DESC LIMIT 1`);
    if (found) {
      const { rows } = await client.execute(sql`SELECT 1 FROM chat_rooms r WHERE r.id = ${found.id} AND ${canRead(userId, found.id)} AND (r.state <> 'new' OR public.chat_lets(${userId}, ${otherId}))`);
      return rows.length ? found.id : null;
    }
    const { rows: [room] } = await client.execute<{ id: number }>(sql`INSERT INTO chat_rooms (kind, state, "startedById")
      SELECT 'private', 'new', ${userId}::int FROM settings WHERE "enableChat" AND public.chat_lets(${userId}, ${otherId})
        AND (SELECT count(*) FROM chat_rooms r WHERE r."startedById" = ${userId} AND r.state = 'new') < ${MAX_EMPTY} RETURNING id`);
    if (!room) return null;
    await client.insert(chatMembers).values([{ roomId: room.id, userId }, { roomId: room.id, userId: otherId }]);
    return room.id;
  })

  // the last one to say something first. `asking`: only who wrote to this player and is waiting to be accepted
  static conversations = maybeTransaction('listConversations', async (client, userId: number, { asking, limit, offset }: Page & { asking: boolean }) => {
    const from = sql`FROM chat_members me JOIN chat_rooms r ON r.id = me."roomId" JOIN chat_members o ON o."roomId" = r.id AND o."userId" <> me."userId"
      JOIN LATERAL (SELECT m.* FROM chat_messages m WHERE m."roomId" = r.id AND m."hiddenAt" IS NULL ORDER BY m.id DESC LIMIT 1) last ON true
      WHERE me."userId" = ${userId} AND public.chat_can_read(${userId}, r.id) AND ${asking
        ? sql`r.state = 'asked' AND r."startedById" <> ${userId}` : sql`(r.state = 'open' OR r."startedById" = ${userId})`}`;
    const [{ rows }, { rows: [count] }] = [
      await client.execute<Conversation>(sql`SELECT r.id, me.unread, last."userId" = ${userId} AS mine, last.text, cardinality(last.offers || last.wants) AS cards, to_jsonb(last."createdAt") AS at,
        public.chat_person(o."userId") AS other
        ${from} ORDER BY last.id DESC LIMIT ${limit} OFFSET ${offset}`),
      await client.execute<{ total: number }>(sql`SELECT count(*)::int AS total ${from}`),
    ];
    return { rows, total: count!.total };
  })

  // new messages in conversations, 100 at most, for the number on the site's icon. null: the chat is off. it can't be used without the live service
  static countNew = maybeTransaction('countNewChatMessages', async (client, userId: number): Promise<number | null> => {
    const { rows: [row] } = await client.execute<{ count: number }>(sql`SELECT (SELECT least(coalesce(sum(m.unread), 0), 100)::int FROM chat_members m WHERE m."userId" = ${userId} AND m.unread > 0) AS count
      FROM settings WHERE "enableChat" AND "enableLive"`);
    return row?.count ?? null;
  })

  // from the oldest to the newest. null: not a room this player can read
  static messages = maybeTransaction('listChatMessages', async (client, userId: number, roomId: number, { before, limit }: { before?: number; limit: number }): Promise<{ messages: ChatMessage[]; more: boolean } | null> => {
    const { rows: [open] } = await client.execute<{ open: boolean }>(sql`SELECT ${canRead(userId, roomId)} AS open`);
    if (!open!.open) return null;
    const { rows } = await client.execute<{ json: ChatMessage }>(sql`SELECT public.chat_message_json(m.id) AS json FROM (
      SELECT m.id FROM chat_messages m WHERE m."roomId" = ${roomId} AND m."hiddenAt" IS NULL AND ${before ? sql`m.id < ${before}` : sql`true`}
        AND NOT public.chat_blocked(${userId}, m."userId") ORDER BY m.id DESC LIMIT ${limit + 1}) m ORDER BY m.id DESC`);
    return { messages: rows.slice(0, limit).map(r => r.json).reverse(), more: rows.length > limit };
  })

  // of a private one: who the other is, and whether this player has to accept it first
  static about = maybeTransaction('aboutConversation', async (client, userId: number, roomId: number): Promise<{ other: ChatMessage['by']; asking: boolean } | null> => {
    const { rows: [row] } = await client.execute<{ other: ChatMessage['by']; asking: boolean }>(sql`
      SELECT r.state IN ('asked', 'declined') AND r."startedById" <> ${userId} AS asking, public.chat_person(o."userId") AS other
      FROM chat_rooms r JOIN chat_members o ON o."roomId" = r.id AND o."userId" <> ${userId} WHERE r.id = ${roomId} AND ${canRead(userId, roomId)}`);
    return row ?? null;
  })

  // someone in this conversation, or who wrote in this room. their page may not open, when they are private
  static isThere = maybeTransaction('isInChatRoom', async (client, userId: number, roomId: number, otherId: number): Promise<boolean> => {
    const { rows: [row] } = await client.execute<{ there: boolean }>(sql`SELECT ${canRead(userId, roomId)} AND (EXISTS (SELECT 1 FROM chat_members m WHERE m."roomId" = ${roomId} AND m."userId" = ${otherId})
      OR EXISTS (SELECT 1 FROM chat_messages m WHERE m."roomId" = ${roomId} AND m."userId" = ${otherId})) AS there`);
    return row!.there;
  })

  // false: there is nothing of theirs to answer
  static answer = maybeTransaction('answerConversation', async (client, userId: number, roomId: number, accept: boolean): Promise<boolean> => {
    const done = await client.update(chatRooms).set({ state: accept ? 'open' : 'declined' })
      .where(and(eq(chatRooms.id, roomId), inArray(chatRooms.state, accept ? ['asked', 'declined'] : ['asked']), sql`${chatRooms.startedById} <> ${userId}`, canRead(userId, roomId))).returning({ id: chatRooms.id });
    if (done.length && !accept) await client.update(chatMembers).set({ unread: 0 }).where(and(eq(chatMembers.roomId, roomId), eq(chatMembers.userId, userId)));
    return done.length > 0;
  })

  // the staff's side. an open page loses the message within a second or two
  static takeDown = maybeTransaction('takeDownChatMessage', async (client, messageId: number): Promise<boolean> =>
    (await client.update(chatMessages).set({ hiddenAt: sql`now()` }).where(and(eq(chatMessages.id, messageId), isNull(chatMessages.hiddenAt))).returning({ id: chatMessages.id })).length > 0)

  static allRooms = () => db.select({ id: chatRooms.id, name: categories.name, isClosed: chatRooms.isClosed, today: sql<number>`(SELECT count(*)::int FROM chat_messages m WHERE m."roomId" = chat_rooms.id AND m."createdAt" > now() - interval '1 day')` })
    .from(chatRooms).leftJoin(categories, eq(categories.id, chatRooms.categoryId)).where(sql`${chatRooms.kind} <> 'private'`).orderBy(sql`${chatRooms.categoryId} IS NOT NULL`, desc(categories.eventStartsAt), categories.id);

  static setClosed = maybeTransaction('setChatRoomClosed', async (client, roomId: number, isClosed: boolean): Promise<boolean> =>
    (await client.update(chatRooms).set({ isClosed }).where(and(eq(chatRooms.id, roomId), sql`${chatRooms.kind} <> 'private'`)).returning({ id: chatRooms.id })).length > 0)

  // a message in an open report stays until it's answered
  static purge = maybeTransaction('purgeChat', async (client) => {
    await client.delete(chatMessages).where(sql`${chatMessages.createdAt} < now() - make_interval(days => ${CHAT_DAYS})
      AND NOT EXISTS (SELECT 1 FROM reports r WHERE r."chatMessageId" = chat_messages.id AND r."decisionId" IS NULL)`);
    // opened and never used
    await client.delete(chatRooms).where(and(eq(chatRooms.state, 'new'), lt(chatRooms.createdAt, sql`now() - interval '1 day'`)));
  })
}
