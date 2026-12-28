import { and, asc, desc, eq, gt, isNotNull, isNull, lte, sql } from "drizzle-orm";
import { maybeTransaction, type DrizzleClient } from "./decorators";
import { isUniqueViolation } from "./errors";
import { unrevealedCategories } from "./eventQueries";
import { EVENT_COLLECTIONS_ON_DRAW, eventState } from "./eventRules";
import { cardSubcategories, cards, categories, subcategories } from "./schemas/cards";

export type EventInput = { name: string; emoji: string; drawImageUrl: string | null; startsAt: Date; endsAt: Date };
type Refusal = { ok: false; reason: 'dates' | 'name' | 'not_found' };

const cardCount = sql<number>`count(${cardSubcategories.cardId})::int`;
const dates = { eventStartsAt: categories.eventStartsAt, eventEndsAt: categories.eventEndsAt };
const event = { id: categories.id, name: categories.name, emoji: categories.emoji, drawImageUrl: categories.drawImageUrl, ...dates };

const refuseTakenName = (e: unknown): Refusal => {
  if (isUniqueViolation(e)) return { ok: false, reason: 'name' };
  throw e;
};

const createTx = maybeTransaction('createEvent', async (client, { startsAt, endsAt, ...input }: EventInput) =>
  client.insert(categories).values({ ...input, eventStartsAt: startsAt, eventEndsAt: endsAt, eventVisibleFrom: startsAt, subcategoriesOnDraw: EVENT_COLLECTIONS_ON_DRAW })
    .returning({ id: categories.id }).then(rows => rows[0]!.id))

const updateTx = maybeTransaction('updateEvent', async (client, id: number, { startsAt, endsAt, ...input }: Partial<EventInput>): Promise<{ ok: true } | Refusal> => {
  const [current] = await client.select().from(categories).where(and(eq(categories.id, id), isNotNull(categories.eventStartsAt))).for('update');
  if (!current) return { ok: false, reason: 'not_found' };
  const start = startsAt ?? current.eventStartsAt!;
  const end = endsAt ?? current.eventEndsAt!;
  if (start >= end) return { ok: false, reason: 'dates' };
  // what players have already seen stays visible, even while it waits to come back
  const eventVisibleFrom = current.eventVisibleFrom! > new Date() ? start : current.eventVisibleFrom;
  await client.update(categories).set({ ...input, eventStartsAt: start, eventEndsAt: end, eventVisibleFrom }).where(eq(categories.id, id));
  return { ok: true };
})

// the collection outside of events with the same name, whose /clc shows the cards of this one
export async function namesake(client: DrizzleClient, name: string): Promise<number | null> {
  const [found] = await client.select({ id: subcategories.id }).from(subcategories).innerJoin(categories, eq(categories.id, subcategories.categoryId))
    .where(and(sql`lower(${subcategories.name}) = lower(${name})`, isNull(categories.eventStartsAt), eq(subcategories.isSecondary, false)))
    .orderBy(subcategories.id).limit(1);
  return found?.id ?? null;
}

export class EventsDB {
  static create = async (input: EventInput): Promise<{ ok: true; id: number } | Refusal> => {
    if (input.startsAt >= input.endsAt) return { ok: false, reason: 'dates' };
    return createTx(input).then(id => ({ ok: true as const, id }), refuseTakenName);
  }

  static update = async (id: number, input: Partial<EventInput>) => updateTx(id, input).catch(refuseTakenName)

  static end = maybeTransaction('endEvent', async (client, id: number): Promise<boolean> => {
    const now = new Date();
    const ended = await client.update(categories).set({ eventEndsAt: now })
      .where(and(eq(categories.id, id), lte(categories.eventStartsAt, now), gt(categories.eventEndsAt, now))).returning({ id: categories.id });
    return ended.length > 0;
  })

  // the ones in /girar now: an event without cards would only waste the click
  static getActive = maybeTransaction('getActiveEvents', async (client) => {
    const now = new Date();
    return client.select(event).from(categories)
      .where(and(lte(categories.eventStartsAt, now), gt(categories.eventEndsAt, now), eq(categories.isHidden, false), sql`EXISTS (
        SELECT 1 FROM subcategories s JOIN card_subcategories cs ON cs."subcategoryId" = s.id WHERE s."categoryId" = ${categories.id} AND NOT s."isSecondary")`))
      .orderBy(categories.eventEndsAt, categories.id).then(rows => rows.map(r => ({ ...r, eventEndsAt: r.eventEndsAt! })));
  })

  static getState = maybeTransaction('getEventState', async (client, id: number) => {
    const [found] = await client.select(dates).from(categories).where(eq(categories.id, id));
    return found && eventState(found);
  })

  static list = maybeTransaction('listEvents', async (client) =>
    client.select({ ...event, cardCount, collectionCount: sql<number>`count(DISTINCT ${subcategories.id})::int` }).from(categories)
      .leftJoin(subcategories, and(eq(subcategories.categoryId, categories.id), eq(subcategories.isSecondary, false)))
      .leftJoin(cardSubcategories, and(eq(cardSubcategories.subcategoryId, subcategories.id), eq(cardSubcategories.isMain, true)))
      .where(isNotNull(categories.eventStartsAt)).groupBy(categories.id).orderBy(desc(categories.eventStartsAt), desc(categories.id)))

  static get = maybeTransaction('getEvent', async (client, id: number) => {
    const [found] = await client.select(event).from(categories).where(and(eq(categories.id, id), isNotNull(categories.eventStartsAt)));
    if (!found) return undefined;
    const collections = await client.select({
      id: subcategories.id,
      name: subcategories.name,
      cardCount,
      images: sql<string[]>`(coalesce(array_agg(${cards.imageUrl} ORDER BY ${cards.id}) FILTER (WHERE ${cards.imageUrl} IS NOT NULL), '{}'))[1:4]`,
      appearsInId: subcategories.appearsInId,
      appearsInName: sql<string | null>`(SELECT s.name FROM subcategories s WHERE s.id = ${subcategories.appearsInId})`,
    }).from(subcategories)
      .leftJoin(cardSubcategories, and(eq(cardSubcategories.subcategoryId, subcategories.id), eq(cardSubcategories.isMain, true)))
      .leftJoin(cards, eq(cards.id, cardSubcategories.cardId))
      .where(and(eq(subcategories.categoryId, id), eq(subcategories.isSecondary, false))).groupBy(subcategories.id).orderBy(asc(subcategories.name), subcategories.id);
    return { ...found, collections };
  })

  // which normal collection shows this one's cards. false when one of them isn't what it should be
  static link = maybeTransaction('linkEventCollection', async (client, id: number, appearsInId: number | null): Promise<boolean> => {
    const isEvent = async (subcategoryId: number) => (await client.select({ at: categories.eventStartsAt }).from(subcategories)
      .innerJoin(categories, eq(categories.id, subcategories.categoryId)).where(eq(subcategories.id, subcategoryId))).map(r => r.at !== null)[0];
    if (await isEvent(id) !== true || (appearsInId !== null && await isEvent(appearsInId) !== false)) return false;
    await client.update(subcategories).set({ appearsInId }).where(eq(subcategories.id, id));
    return true;
  })

  // the events with cards in the /clc of this collection, newest first
  static getShownIn = maybeTransaction('getEventsShownIn', async (client, subcategoryId: number) =>
    client.select({ id: categories.id, name: categories.name, emoji: categories.emoji, subcategoryIds: sql<number[]>`array_agg(${subcategories.id})` })
      .from(subcategories).innerJoin(categories, eq(categories.id, subcategories.categoryId))
      .where(and(eq(subcategories.appearsInId, subcategoryId), sql`${categories.id} NOT IN ${unrevealedCategories()}`))
      .groupBy(categories.id).orderBy(desc(categories.eventStartsAt), desc(categories.id)))
}
