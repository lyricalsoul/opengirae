import { and, asc, desc, eq, gt, inArray, sql } from "drizzle-orm";
import { maybeTransaction, type DrizzleClient } from "./decorators";
import { cards, userCards, wishlist } from "./schemas/cards";
import { discotecaEntries, discotecaWishlist, userDiscoteca } from "./schemas/discoteca";
import { tradeListingItems, tradeListings } from "./schemas/tradeMarket";
import { users } from "./schemas/users";
import { itemKey, LISTING_DAYS, MAX_LISTING_OPTIONS, MAX_OPEN_LISTINGS, sideProblem, type SideProblem, type TradeItem } from "./tradeRules";

const DAY_MS = 24 * 60 * 60 * 1000;

const cardIds = (items: TradeItem[]) => items.flatMap(i => i.cardId ?? []);
const entryIds = (items: TradeItem[]) => items.flatMap(i => i.entryId ?? []);

export type NewListing = { givesTroco: boolean; wantsWishlist: boolean; give: TradeItem[]; options: TradeItem[][] };
export type ListingRefusal = SideProblem | 'both_sides' | 'not_found' | 'not_owned' | 'empty_wishlist' | 'already_wants_wishlist' | 'too_many_listings' | 'private' | 'banned';
export type Listing = typeof tradeListings.$inferSelect & { give: TradeItem[]; options: TradeItem[][] };

const openListing = () => and(eq(tradeListings.status, 'open'), gt(tradeListings.expiresAt, new Date()));

// locks the rows, so nobody can sell them between this and the write
async function hasAll(client: DrizzleClient, userId: number, items: TradeItem[]): Promise<boolean> {
  const owned = new Map<string, number>();
  if (cardIds(items).length) {
    const rows = await client.select({ id: userCards.cardId, count: userCards.count }).from(userCards)
      .where(and(eq(userCards.userId, userId), inArray(userCards.cardId, cardIds(items)))).orderBy(userCards.cardId).for('update');
    for (const { id, count } of rows) owned.set(itemKey({ cardId: id, entryId: null }), count);
  }
  if (entryIds(items).length) {
    const rows = await client.select({ id: userDiscoteca.entryId, count: userDiscoteca.count }).from(userDiscoteca)
      .where(and(eq(userDiscoteca.userId, userId), inArray(userDiscoteca.entryId, entryIds(items)))).orderBy(userDiscoteca.entryId).for('update');
    for (const { id, count } of rows) owned.set(itemKey({ cardId: null, entryId: id }), count);
  }
  return items.every(i => (owned.get(itemKey(i)) ?? 0) >= i.count);
}

async function markTradable(client: DrizzleClient, userId: number, items: TradeItem[]) {
  if (cardIds(items).length) await client.update(userCards).set({ tradable: true }).where(and(eq(userCards.userId, userId), inArray(userCards.cardId, cardIds(items))));
  if (entryIds(items).length) await client.update(userDiscoteca).set({ tradable: true }).where(and(eq(userDiscoteca.userId, userId), inArray(userDiscoteca.entryId, entryIds(items))));
}

async function allExist(client: DrizzleClient, items: TradeItem[]): Promise<boolean> {
  const [cardSet, entrySet] = [new Set(cardIds(items)), new Set(entryIds(items))];
  const found = (cardSet.size ? await client.$count(cards, inArray(cards.id, [...cardSet])) : 0)
    + (entrySet.size ? await client.$count(discotecaEntries, inArray(discotecaEntries.id, [...entrySet])) : 0);
  return found === cardSet.size + entrySet.size;
}

const hasWishlist = async (client: DrizzleClient, userId: number): Promise<boolean> =>
  (await client.select({ x: sql`1` }).from(wishlist).where(eq(wishlist.userId, userId)).limit(1)).length > 0
  || (await client.select({ x: sql`1` }).from(discotecaWishlist).where(eq(discotecaWishlist.userId, userId)).limit(1)).length > 0;

const toItem = ({ cardId, entryId, count }: TradeItem): TradeItem => ({ cardId, entryId, count });

async function withItems(client: DrizzleClient, rows: Array<typeof tradeListings.$inferSelect>): Promise<Listing[]> {
  if (rows.length === 0) return [];
  const items = await client.select().from(tradeListingItems).where(inArray(tradeListingItems.listingId, rows.map(r => r.id))).orderBy(asc(tradeListingItems.id));
  return rows.map(row => {
    const own = items.filter(i => i.listingId === row.id);
    const optionNumbers = [...new Set(own.map(i => i.option))].filter(o => o > 0).sort();
    return { ...row, give: own.filter(i => i.option === 0).map(toItem), options: optionNumbers.map(o => own.filter(i => i.option === o).map(toItem)) };
  });
}

export class TradeMarketDB {
  static publish = maybeTransaction('publishTradeListing', async (client, userId: number, { givesTroco, wantsWishlist, give, options }: NewListing): Promise<{ ok: true; listingId: number } | { ok: false; reason: ListingRefusal }> => {
    const refuse = (reason: ListingRefusal) => ({ ok: false as const, reason });

    const sides = givesTroco ? options : [give, ...options];
    if (options.length === 0 && !wantsWishlist) return refuse('empty');
    if (options.length > MAX_LISTING_OPTIONS) return refuse('too_many');
    for (const side of sides) {
      const problem = sideProblem(side);
      if (problem) return refuse(problem);
    }
    const given = givesTroco ? [] : give;
    const givenKeys = new Set(given.map(itemKey));
    if (options.flat().some(i => givenKeys.has(itemKey(i)))) return refuse('both_sides');

    // the lock makes one player's listings take turns, which the limits below count on
    const [user] = await client.select({ isBanned: users.isBanned, privacyMode: users.privacyMode }).from(users).where(eq(users.id, userId)).for('update');
    if (!user || user.isBanned) return refuse('banned');
    if (user.privacyMode) return refuse('private');

    const open = await client.select({ wantsWishlist: tradeListings.wantsWishlist }).from(tradeListings).where(and(eq(tradeListings.userId, userId), eq(tradeListings.status, 'open')));
    if (open.length >= MAX_OPEN_LISTINGS) return refuse('too_many_listings');
    if (wantsWishlist && open.some(l => l.wantsWishlist)) return refuse('already_wants_wishlist');
    if (wantsWishlist && !(await hasWishlist(client, userId))) return refuse('empty_wishlist');
    if (!(await allExist(client, options.flat()))) return refuse('not_found');
    if (!(await hasAll(client, userId, given))) return refuse('not_owned');

    // every refusal is above, so a refused listing changes nothing
    await markTradable(client, userId, given);
    const [listing] = await client.insert(tradeListings).values({ userId, givesTroco, wantsWishlist, expiresAt: new Date(Date.now() + LISTING_DAYS * DAY_MS) }).returning({ id: tradeListings.id });
    const listingId = listing!.id;
    const rows = [given, ...options].flatMap((side, option) => side.map(i => ({ ...toItem(i), listingId, option })));
    if (rows.length) await client.insert(tradeListingItems).values(rows);
    return { ok: true, listingId };
  })

  static getListings = maybeTransaction('getTradeListings', async (client, userId: number): Promise<Listing[]> =>
    withItems(client, await client.select().from(tradeListings).where(and(eq(tradeListings.userId, userId), openListing())).orderBy(desc(tradeListings.id))))

  static getListing = maybeTransaction('getTradeListing', async (client, listingId: number): Promise<Listing | null> =>
    (await withItems(client, await client.select().from(tradeListings).where(and(eq(tradeListings.id, listingId), openListing()))))[0] ?? null)

  static closeListing = maybeTransaction('closeTradeListing', async (client, userId: number, listingId: number): Promise<boolean> => {
    const closed = await client.update(tradeListings).set({ status: 'cancelled' })
      .where(and(eq(tradeListings.id, listingId), eq(tradeListings.userId, userId), eq(tradeListings.status, 'open'))).returning({ id: tradeListings.id });
    return closed.length > 0;
  })
}
