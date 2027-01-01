import { and, desc, eq, gt, isNull, lt, lte, sql } from "drizzle-orm";
import { maybeTransaction, type DrizzleClient } from "./decorators";
import { notifications } from "./schemas/notifications";
import { ascensionAccounts, ascensions } from "./schemas/prestige";

type OneItem = { cardId: number; entryId?: undefined } | { entryId: number; cardId?: undefined };

// everything the list can show. a new kind also needs its text in packages/i18n/texts/site/notices.pkl.
// `by` is the player who did it, and `cardId` and `entryId` are what the picture shows
export type NoticeData = {
  outbid: { auctionId: number; cardId: number; amount: number; current: number };
  sold: { auctionId: number; cardId: number; amount: number; fee: number };
  won: { auctionId: number; cardId: number };
  auctionExpired: { auctionId: number; cardId: number };
  auctionCancelled: { auctionId: number; cardId: number };
  bidReturned: { auctionId: number; cardId: number; amount: number };
  watched: { auctionId: number; cardId: number; by: number };
  offer: { offerId: number; by: number };
  counter: { offerId: number; by: number };
  match: { offerId: number; by: number };
  accepted: { offerId: number; by: number };
  declined: { offerId: number; by: number };
  drawsFull: { count: number };
  wishesOnSale: { count: number } & OneItem;
  // `messageId`: what they wrote with it, in gift_messages
  pix: { by: number; coins: number; messageId?: number; thanked?: boolean };
  donation: { by: number; count: number; messageId?: number; thanked?: boolean } & OneItem;
  thanks: { by: number };
  donationReverted: { count: number } & OneItem;
  collection: { subcategoryId: number; coins: number };
  cativeiro: { count: number } & OneItem;
  uploadApproved: OneItem;
  uploadRejected: OneItem;
  givenCoins: { count: number };
  givenDraws: { count: number };
  givenCard: { cardId: number; count: number };
  takenCoins: { count: number };
  takenDraws: { count: number };
  takenCard: { cardId: number; count: number };
  cardsHeld: object;
  cardsReturned: object;
  // `workflowId` is the /conectar waiting for the answer, until `until`. `closed` once it isn't
  connectAsk: { by: number; workflowId: string; until: number; closed?: boolean };
  connected: { by: number };
  connectRefused: { by: number };
  disconnected: { by: number };
  ascendAsk: { by: number; ascensionId: number };
  ascended: { prestige: number };
  ascendRefused: { by: number };
  ascendExpired: { by: number };
  ascendChanged: object;
  // the answer to a report about `by`
  reportUpheld: { by: number };
  reportDismissed: { by: number };
};

export type NoticeKind = keyof NoticeData;
export type Notice = { [K in NoticeKind]: { kind: K } & NoticeData[K] }[NoticeKind];
export type SavedNotice = { id: number; readAt: Date | null; createdAt: Date; notice: Notice };

export const NOTICE_DAYS = 90;
// the most the bell counts
export const MAX_UNREAD = 100;

const saved = ({ id, kind, data, readAt, createdAt }: typeof notifications.$inferSelect): SavedNotice =>
  ({ id, readAt, createdAt, notice: { kind, ...(data as object) } as Notice });

// for a change that has to be saved together with what it tells
export async function saveNotice(client: DrizzleClient, userId: number, { kind, ...data }: Notice): Promise<number> {
  const [row] = await client.insert(notifications).values({ userId, kind, data }).returning({ id: notifications.id });
  return row!.id;
}

export class NotificationsDB {
  static add = maybeTransaction('addNotification', saveNotice)

  // newest first, from `before` on
  static list = maybeTransaction('listNotifications', async (client, userId: number, limit: number, before?: number): Promise<SavedNotice[]> =>
    (await client.select().from(notifications)
      .where(and(eq(notifications.userId, userId), before === undefined ? undefined : lt(notifications.id, before)))
      .orderBy(desc(notifications.id)).limit(limit)).map(saved))

  static get = maybeTransaction('getNotification', async (client, userId: number, id: number): Promise<SavedNotice | undefined> =>
    (await client.select().from(notifications).where(and(eq(notifications.id, id), eq(notifications.userId, userId)))).map(saved)[0])

  static countUnread = maybeTransaction('countUnreadNotifications', async (client, userId: number): Promise<number> =>
    (await client.select({ id: notifications.id }).from(notifications).where(and(eq(notifications.userId, userId), isNull(notifications.readAt))).limit(MAX_UNREAD)).length)

  // up to the newest one the player saw, so one that arrives meanwhile stays new
  static markRead = maybeTransaction('markNotificationsRead', async (client, userId: number, upTo: number) => {
    await client.update(notifications).set({ readAt: sql`now()` }).where(and(eq(notifications.userId, userId), lte(notifications.id, upTo), isNull(notifications.readAt)));
  })

  // up to the newest one the player saw too. what still waits for an answer stays, or nobody could answer it
  static clear = maybeTransaction('clearNotifications', async (client, userId: number, upTo: number) => {
    const asked = client.select({ id: ascensions.id }).from(ascensions).innerJoin(ascensionAccounts, eq(ascensionAccounts.ascensionId, ascensions.id))
      .where(and(eq(ascensionAccounts.userId, userId), isNull(ascensionAccounts.acceptedAt), eq(ascensions.status, "waiting"), gt(ascensions.expiresAt, new Date())));
    const { kind, data } = notifications;
    await client.delete(notifications).where(and(eq(notifications.userId, userId), lte(notifications.id, upTo),
      sql`NOT (${kind} = 'connectAsk' AND NOT ${data} ? 'closed' AND (${data}->>'until')::bigint > ${Date.now()}::bigint)`,
      sql`NOT (${kind} = 'ascendAsk' AND (${data}->>'ascensionId')::int IN ${asked})`));
  })

  // the question was answered or nobody waits for it anymore
  static closeQuestion = maybeTransaction('closeNotificationQuestion', async (client, id: number) => {
    await client.update(notifications).set({ data: sql`${notifications.data} || '{"closed": true}'` }).where(eq(notifications.id, id));
  })

  // once for each gift. who gave it, or undefined when it was already done or isn't a gift
  static thank = maybeTransaction('thankForGift', async (client, userId: number, id: number): Promise<number | undefined> => {
    const { kind, data } = notifications;
    const [row] = await client.update(notifications).set({ data: sql`${data} || '{"thanked": true}'` })
      .where(and(eq(notifications.id, id), eq(notifications.userId, userId), sql`${kind} IN ('pix', 'donation')`, sql`NOT ${data} ? 'thanked'`)).returning();
    return row && (row.data as { by: number }).by;
  })

  static purge = maybeTransaction('purgeNotifications', async (client) => {
    await client.delete(notifications).where(lt(notifications.createdAt, sql`now() - make_interval(days => ${NOTICE_DAYS})`));
  })
}
