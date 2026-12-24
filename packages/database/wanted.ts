import { and, desc, eq, gt, gte, lte, sql } from "drizzle-orm";
import { db } from "./index";
import { CardsDB } from "./cards";
import { WANTED_MAX_COPIES, WANTED_REWARD } from "./constants";
import { maybeTransaction, type DrizzleClient } from "./decorators";
import { EconomyDB } from "./economy";
import { userCards } from "./schemas/cards";
import { AllocationId } from "./schemas/economy";
import { users } from "./schemas/users";
import { wantedCards, wantedClaims } from "./schemas/wanted";

const DAY_MS = 24 * 60 * 60 * 1000;
// a monday at midnight in brasília
const FIRST_MONDAY = Date.UTC(1970, 0, 5, 3);

export function wantedWeek(at: Date): { startsAt: Date; endsAt: Date } {
  const start = FIRST_MONDAY + Math.floor((at.getTime() - FIRST_MONDAY) / (7 * DAY_MS)) * 7 * DAY_MS;
  return { startsAt: new Date(start), endsAt: new Date(start + 7 * DAY_MS) };
}

// rare, still possible to draw, and never wanted before. copies held by an auction or a hipoteca are out of user_cards but still exist
const eligible = sql`
  SELECT c.id FROM cards c
  JOIN rarities r ON r.id = c."rarityId"
  JOIN card_subcategories cs ON cs."cardId" = c.id AND cs."isMain"
  JOIN subcategories s ON s.id = cs."subcategoryId"
  JOIN categories k ON k.id = s."categoryId"
  WHERE r.weight > 0 AND c."rarityModifier" > 0 AND s."rarityModifier" > 0 AND NOT s."isSecondary" AND NOT k."isHidden"
    AND NOT EXISTS (SELECT 1 FROM wanted_cards w WHERE w."cardId" = c.id)
    AND (SELECT COALESCE(SUM(count), 0) FROM user_cards WHERE "cardId" = c.id)
      + (SELECT COUNT(*) FROM auctions WHERE "cardId" = c.id AND status = 'active')
      + (SELECT COALESCE(SUM(count), 0) FROM hipoteca_holdings WHERE "cardId" = c.id) <= ${WANTED_MAX_COPIES}`;

// 0 on the last day. rounded, so a card picked a few seconds into monday has 7
export function daysLeft(endsAt: Date): number {
  const days = (endsAt.getTime() - Date.now()) / DAY_MS;
  return days < 1 ? 0 : Math.round(days);
}

const openAt = (now: Date) => and(lte(wantedCards.startsAt, now), gt(wantedCards.endsAt, now));

export type Refusal = 'over' | 'banned' | 'already' | 'not_owned' | 'no_funds';
export type HandInResult = { ok: true; reward: number } | { ok: false; reason: Refusal };

export class WantedDB {
  static eligibleCardIds = async (): Promise<number[]> => (await db.execute<{ id: number }>(eligible)).rows.map(r => r.id)

  // null when this week already has a card, nothing qualifies or there's no money for one reward
  static pick = maybeTransaction('pickWanted', async (client: DrizzleClient, at: Date) => {
    const { startsAt, endsAt } = wantedWeek(at);
    const [existing] = await client.select({ id: wantedCards.id }).from(wantedCards).where(eq(wantedCards.startsAt, startsAt));
    if (existing || await EconomyDB.getAllocatedPortion(AllocationId.PROCURASE, client) < WANTED_REWARD) return null;

    const [card] = (await client.execute<{ id: number }>(sql`${eligible} ORDER BY random() LIMIT 1`)).rows;
    if (!card) return null;
    const [picked] = await client.insert(wantedCards).values({ cardId: card.id, reward: WANTED_REWARD, startsAt, endsAt }).onConflictDoNothing().returning();
    return picked ?? null;
  })

  // refusal: why this player can't hand the card in, null when they can
  static getOpen = maybeTransaction('getOpenWanted', async (client, userId: number, now: Date = new Date()) => {
    const [wanted] = await client.select().from(wantedCards).where(openAt(now)).orderBy(desc(wantedCards.startsAt)).limit(1);
    if (!wanted) return null;
    const [card] = await client.select({ count: userCards.count }).from(userCards).where(and(eq(userCards.userId, userId), eq(userCards.cardId, wanted.cardId)));
    const [claim] = await client.select().from(wantedClaims).where(and(eq(wantedClaims.wantedId, wanted.id), eq(wantedClaims.userId, userId)));
    const owned = card?.count ?? 0;
    const refusal: Refusal | null = claim ? 'already'
      : await EconomyDB.getAllocatedPortion(AllocationId.PROCURASE, client) < wanted.reward ? 'no_funds'
      : owned === 0 ? 'not_owned' : null;
    return { ...wanted, owned, refusal };
  })

  static handIn = maybeTransaction('handInWanted', async (client, userId: number, wantedId: number, now: Date = new Date()): Promise<HandInResult> => {
    const [wanted] = await client.select().from(wantedCards).where(and(eq(wantedCards.id, wantedId), openAt(now)));
    if (!wanted) return { ok: false, reason: 'over' };

    // the locks make one account's attempts take turns. card before user, the order selling and trading use, or they deadlock
    const [held] = await client.select({ count: userCards.count }).from(userCards)
      .where(and(eq(userCards.userId, userId), eq(userCards.cardId, wanted.cardId), gte(userCards.count, 1))).for('update');
    const [user] = await client.select({ isBanned: users.isBanned }).from(users).where(eq(users.id, userId)).for('update');
    if (!user || user.isBanned) return { ok: false, reason: 'banned' };

    const [claim] = await client.select().from(wantedClaims).where(and(eq(wantedClaims.wantedId, wantedId), eq(wantedClaims.userId, userId)));
    if (claim) return { ok: false, reason: 'already' };

    if (!held) return { ok: false, reason: 'not_owned' };

    // the first write, so every refusal above and this one leave nothing behind
    if (!(await EconomyDB.spendFromAllocation(client, AllocationId.PROCURASE, wanted.reward))) return { ok: false, reason: 'no_funds' };
    await client.insert(wantedClaims).values({ wantedId, userId });
    await CardsDB.removeUserCardsWithClient(client, userId, wanted.cardId, 1);
    await client.update(users).set({ coins: sql`${users.coins} + ${wanted.reward}` }).where(eq(users.id, userId));
    return { ok: true, reward: wanted.reward };
  })
}
