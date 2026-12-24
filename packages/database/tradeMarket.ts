import { and, asc, desc, eq, gt, inArray, isNull, lte, ne, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { CardsDB } from "./cards";
import { maybeTransaction, type DrizzleClient } from "./decorators";
import { EconomyDB } from "./economy";
import { cards, rarities, userCards, wishlist } from "./schemas/cards";
import { discotecaEntries, discotecaWishlist, userDiscoteca } from "./schemas/discoteca";
import { tradeListingItems, tradeListings, tradeOfferItems, tradeOffers } from "./schemas/tradeMarket";
import { users } from "./schemas/users";
import { cancelOffers } from "./tradeCleanup";
import { answersFrom, listingWindow, marketPage, matchCandidates, otherListings, wantedBy, type MarketRow } from "./tradeQueries";
import {
  itemKey, LISTING_DAYS, MAX_LISTING_OPTIONS, MAX_OPEN_LISTINGS, MAX_WAITING_OFFERS, MAX_WAITING_OFFERS_TO_ONE, MATCHES_PER_CHECK, MATCH_MESSAGES_PER_DAY, OFFER_DAYS,
  pairUp, settlesAtOnce, sideProblem,
  type RankedItem, type SideProblem, type TradeItem,
} from "./tradeRules";

const DAY_MS = 24 * 60 * 60 * 1000;
// more than are sent, because some can't be paired
const MATCH_CANDIDATES = 50;

const cardIds = (items: TradeItem[]) => items.flatMap(i => i.cardId ?? []);
const entryIds = (items: TradeItem[]) => items.flatMap(i => i.entryId ?? []);

export type NewListing = { givesTroco: boolean; wantsWishlist: boolean; give: TradeItem[]; options: TradeItem[][] };
export type ListingRefusal = SideProblem | 'both_sides' | 'not_found' | 'not_owned' | 'empty_wishlist' | 'already_wants_wishlist' | 'too_many_listings' | 'private' | 'banned';
export type Listing = typeof tradeListings.$inferSelect & { give: TradeItem[]; options: TradeItem[][] };

// given is always what the player acting gives, picked what they receive
export type NewOffer = { toUserId: number; listingId?: number; previousOfferId?: number; given: TradeItem[]; picked: TradeItem[] };
export type TradeRefusal = SideProblem | 'both_sides' | 'own' | 'gone' | 'banned' | 'not_owned' | 'unavailable';
export type OfferRefusal = TradeRefusal | 'too_many_offers' | 'too_many_to_player';
export type Offer = NonNullable<Awaited<ReturnType<typeof TradeMarketDB.getOffer>>>;
export type TradeGains = Omit<Awaited<ReturnType<typeof CardsDB.executeMixedTradeWithClient>>, 'trade' | 'crossings'> & { cards: Awaited<ReturnType<typeof CardsDB.executeMixedTradeWithClient>>['crossings'] };

const openListing = () => and(eq(tradeListings.status, 'open'), gt(tradeListings.expiresAt, new Date()));

// locks the rows, so nobody can sell them between this and the write
async function hasAll(client: DrizzleClient, userId: number, items: TradeItem[], onlyTradable = false): Promise<boolean> {
  const owned = new Map<string, number>();
  if (cardIds(items).length) {
    const rows = await client.select({ id: userCards.cardId, count: userCards.count }).from(userCards)
      .where(and(eq(userCards.userId, userId), inArray(userCards.cardId, cardIds(items)), onlyTradable ? userCards.tradable : undefined)).orderBy(userCards.cardId).for('update');
    for (const { id, count } of rows) owned.set(itemKey({ cardId: id, entryId: null }), count);
  }
  if (entryIds(items).length) {
    const rows = await client.select({ id: userDiscoteca.entryId, count: userDiscoteca.count }).from(userDiscoteca)
      .where(and(eq(userDiscoteca.userId, userId), inArray(userDiscoteca.entryId, entryIds(items)), onlyTradable ? userDiscoteca.tradable : undefined)).orderBy(userDiscoteca.entryId).for('update');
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

async function ranked(client: DrizzleClient, items: TradeItem[]): Promise<RankedItem[]> {
  const weights = new Map<string, number>();
  if (cardIds(items).length) {
    const rows = await client.select({ id: cards.id, weight: rarities.weight }).from(cards).innerJoin(rarities, eq(rarities.id, cards.rarityId)).where(inArray(cards.id, cardIds(items)));
    for (const { id, weight } of rows) weights.set(itemKey({ cardId: id, entryId: null }), weight);
  }
  if (entryIds(items).length) {
    const rows = await client.select({ id: discotecaEntries.id, weight: rarities.weight }).from(discotecaEntries).innerJoin(rarities, eq(rarities.id, discotecaEntries.rarityId)).where(inArray(discotecaEntries.id, entryIds(items)));
    for (const { id, weight } of rows) weights.set(itemKey({ cardId: null, entryId: id }), weight);
  }
  // an item that doesn't exist can't fit anything, and settling refuses it anyway
  return items.map(i => ({ ...i, weight: weights.get(itemKey(i)) ?? -1 }));
}

// which of these are on the player's wishlist right now
export async function wishedAmong(client: DrizzleClient, userId: number, items: TradeItem[]) {
  const wishedCards = cardIds(items).length ? await client.select({ id: wishlist.cardId }).from(wishlist).where(and(eq(wishlist.userId, userId), inArray(wishlist.cardId, cardIds(items)))) : [];
  const wishedEntries = entryIds(items).length ? await client.select({ id: discotecaWishlist.entryId }).from(discotecaWishlist).where(and(eq(discotecaWishlist.userId, userId), inArray(discotecaWishlist.entryId, entryIds(items)))) : [];
  return [...wishedCards.map(w => ({ cardId: w.id, entryId: null })), ...wishedEntries.map(w => ({ cardId: null, entryId: w.id }))];
}

async function allowsAtOnce(client: DrizzleClient, listing: Listing, given: TradeItem[], picked: TradeItem[]): Promise<boolean> {
  return settlesAtOnce({
    gives: listing.givesTroco ? null : listing.give,
    options: listing.options,
    wishlist: listing.wantsWishlist ? await wishedAmong(client, listing.userId, given) : [],
  }, await ranked(client, given), await ranked(client, picked));
}

function tradeProblem(given: TradeItem[], picked: TradeItem[]) {
  const givenKeys = new Set(given.map(itemKey));
  return sideProblem(given) ?? sideProblem(picked) ?? (picked.some(i => givenKeys.has(itemKey(i))) ? 'both_sides' as const : null);
}

const playerState = async (client: DrizzleClient, userId: number) =>
  (await client.select({ isBanned: users.isBanned, privacyMode: users.privacyMode }).from(users).where(eq(users.id, userId)))[0] ?? { isBanned: true, privacyMode: true };

// whoever locks an offer locks its listing first, so two answers can't wait on each other
async function lockListing(client: DrizzleClient, listingId: number): Promise<Listing | null> {
  return (await withItems(client, await client.select().from(tradeListings).where(and(eq(tradeListings.id, listingId), openListing())).for('update')))[0] ?? null;
}

const waitingOffer = () => and(eq(tradeOffers.status, 'waiting'), gt(tradeOffers.expiresAt, new Date()));

// only someone who started trading gets messages nobody asked for
const isTrading = async (client: DrizzleClient, userId: number): Promise<boolean> =>
  (await client.select({ id: tradeListings.id }).from(tradeListings).where(and(eq(tradeListings.userId, userId), openListing())).limit(1)).length > 0
  || (await client.select({ id: tradeOffers.id }).from(tradeOffers).where(and(eq(tradeOffers.fromUserId, userId), ne(tradeOffers.kind, 'match'), waitingOffer())).limit(1)).length > 0;

async function insertOffer(client: DrizzleClient, values: typeof tradeOffers.$inferInsert, given: TradeItem[], picked: TradeItem[]): Promise<number> {
  const [offer] = await client.insert(tradeOffers).values(values).returning({ id: tradeOffers.id });
  const offerId = offer!.id;
  await client.insert(tradeOfferItems).values([
    ...given.map(i => ({ ...toItem(i), offerId, side: 'from' as const })),
    ...picked.map(i => ({ ...toItem(i), offerId, side: 'to' as const })),
  ]);
  return offerId;
}

const asCards = (items: TradeItem[]) => items.flatMap(i => i.cardId === null ? [] : { cardId: i.cardId, count: i.count });
const asEntries = (items: TradeItem[]) => items.flatMap(i => i.entryId === null ? [] : { entryId: i.entryId, count: i.count });

// the caller already locked and checked the items
async function settle(client: DrizzleClient, userAId: number, given: TradeItem[], userBId: number, picked: TradeItem[], listingId: number | null, incomeRate: number): Promise<TradeGains> {
  const { crossings, entryGains } = await CardsDB.executeMixedTradeWithClient(client, userAId, asCards(given), asEntries(given), userBId, asCards(picked), asEntries(picked), incomeRate);
  if (listingId !== null) {
    await client.update(tradeListings).set({ status: 'traded' }).where(eq(tradeListings.id, listingId));
    await cancelOffers(client, eq(tradeOffers.listingId, listingId));
  }
  return { cards: crossings, entryGains };
}

async function offerItems(client: DrizzleClient, offerIds: number[]) {
  const items = offerIds.length ? await client.select().from(tradeOfferItems).where(inArray(tradeOfferItems.offerId, offerIds)).orderBy(asc(tradeOfferItems.id)) : [];
  return (id: number, side: 'from' | 'to') => items.filter(i => i.offerId === id && i.side === side).map(toItem);
}

const unsentOffer = () => isNull(tradeOffers.notifiedAt);
const unsentAnswer = () => and(inArray(tradeOffers.status, ['accepted', 'declined']), isNull(tradeOffers.answerNotifiedAt));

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
  // the ...WithClient reads are also used by tradeBrowse.ts
  static offerItemsWithClient = offerItems;

  static listingsWithClient = async (client: DrizzleClient, ids: number[]): Promise<Listing[]> =>
    ids.length ? withItems(client, await client.select().from(tradeListings).where(and(inArray(tradeListings.id, ids), openListing()))) : [];

  static myListingsWithClient = async (client: DrizzleClient, userId: number): Promise<Listing[]> =>
    withItems(client, await client.select().from(tradeListings).where(and(eq(tradeListings.userId, userId), openListing())).orderBy(desc(tradeListings.id)));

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

  static getListings = maybeTransaction('getTradeListings', (client, userId: number): Promise<Listing[]> => TradeMarketDB.myListingsWithClient(client, userId))

  static getListing = maybeTransaction('getTradeListing', async (client, listingId: number): Promise<Listing | null> =>
    (await TradeMarketDB.listingsWithClient(client, [listingId]))[0] ?? null)

  static closeListing = maybeTransaction('closeTradeListing', async (client, userId: number, listingId: number): Promise<boolean> => {
    const closed = await client.update(tradeListings).set({ status: 'cancelled' })
      .where(and(eq(tradeListings.id, listingId), eq(tradeListings.userId, userId), eq(tradeListings.status, 'open'))).returning({ id: tradeListings.id });
    if (closed.length > 0) await cancelOffers(client, eq(tradeOffers.listingId, listingId));
    return closed.length > 0;
  })

  // the income rate is read before the transaction, so it doesn't take a second connection
  static acceptListing = async (userId: number, listingId: number, given: TradeItem[], picked: TradeItem[]) =>
    TradeMarketDB.acceptListingTx(userId, listingId, given, picked, await EconomyDB.getIncomeInflationRate())

  private static acceptListingTx = maybeTransaction('acceptTradeListing', async (client, userId: number, listingId: number, given: TradeItem[], picked: TradeItem[], incomeRate: number): Promise<{ ok: true; offerId: number } | { ok: false; reason: TradeRefusal | 'needs_approval' }> => {
    const refuse = (reason: TradeRefusal | 'needs_approval') => ({ ok: false as const, reason });
    const problem = tradeProblem(given, picked);
    if (problem) return refuse(problem);

    const listing = await lockListing(client, listingId);
    if (!listing) return refuse('gone');
    if (listing.userId === userId) return refuse('own');
    const owner = await playerState(client, listing.userId);
    if (owner.isBanned || owner.privacyMode) return refuse('gone');
    if ((await playerState(client, userId)).isBanned) return refuse('banned');
    if (!(await allowsAtOnce(client, listing, given, picked))) return refuse('needs_approval');
    if (!(await hasAll(client, userId, given))) return refuse('not_owned');
    if (!(await hasAll(client, listing.userId, picked, true))) return refuse('unavailable');

    await markTradable(client, userId, given);
    const gains = await settle(client, userId, given, listing.userId, picked, listingId, incomeRate);
    const now = new Date();
    // no message about the offer itself, only about the trade
    return { ok: true, offerId: await insertOffer(client, { fromUserId: userId, toUserId: listing.userId, listingId, kind: 'direct', status: 'accepted', expiresAt: now, answeredAt: now, notifiedAt: now, gains }, given, picked) };
  })

  static sendOffer = maybeTransaction('sendTradeOffer', async (client, userId: number, { toUserId, given, picked, ...about }: NewOffer): Promise<{ ok: true; offerId: number } | { ok: false; reason: OfferRefusal }> => {
    const refuse = (reason: OfferRefusal) => ({ ok: false as const, reason });
    const problem = tradeProblem(given, picked);
    if (problem) return refuse(problem);
    if (toUserId === userId) return refuse('own');

    const { previousOfferId } = about;
    // a counteroffer is about the same listing, whoever it belongs to
    const listingId = previousOfferId === undefined ? about.listingId
      : (await client.select({ listingId: tradeOffers.listingId }).from(tradeOffers).where(eq(tradeOffers.id, previousOfferId)))[0]?.listingId;
    if (listingId != null) {
      const listing = await lockListing(client, listingId);
      if (!listing || (previousOfferId === undefined && listing.userId !== toUserId)) return refuse('gone');
    }
    if (previousOfferId !== undefined) {
      const [previous] = await client.select({ id: tradeOffers.id }).from(tradeOffers)
        .where(and(eq(tradeOffers.id, previousOfferId), eq(tradeOffers.toUserId, userId), eq(tradeOffers.fromUserId, toUserId), waitingOffer())).for('update');
      if (!previous) return refuse('gone');
    }

    // the lock makes one player's offers take turns, which the limits below count on
    const [me] = await client.select({ isBanned: users.isBanned }).from(users).where(eq(users.id, userId)).for('update');
    if (!me || me.isBanned) return refuse('banned');
    const other = await playerState(client, toUserId);
    // someone private who sent an offer can still get the answer to it
    if (other.isBanned || (other.privacyMode && previousOfferId === undefined)) return refuse('gone');

    // an answer always goes through: it takes the place of the offer it closes
    if (previousOfferId === undefined) {
      const waiting = await client.select({ toUserId: tradeOffers.toUserId }).from(tradeOffers).where(and(eq(tradeOffers.fromUserId, userId), ne(tradeOffers.kind, 'match'), waitingOffer()));
      if (waiting.length >= MAX_WAITING_OFFERS) return refuse('too_many_offers');
      if (waiting.filter(o => o.toUserId === toUserId).length >= MAX_WAITING_OFFERS_TO_ONE) return refuse('too_many_to_player');
    }
    if (!(await hasAll(client, userId, given))) return refuse('not_owned');
    if (!(await hasAll(client, toUserId, picked, true))) return refuse('unavailable');

    await markTradable(client, userId, given);
    const now = new Date();
    if (previousOfferId !== undefined) await client.update(tradeOffers).set({ status: 'countered', answeredAt: now }).where(eq(tradeOffers.id, previousOfferId));
    const tell = previousOfferId !== undefined || await isTrading(client, toUserId);
    return { ok: true, offerId: await insertOffer(client, { fromUserId: userId, toUserId, listingId, previousOfferId, expiresAt: new Date(now.getTime() + OFFER_DAYS * DAY_MS), notifiedAt: tell ? null : now }, given, picked) };
  })

  static acceptOffer = async (userId: number, offerId: number) =>
    TradeMarketDB.acceptOfferTx(userId, offerId, await EconomyDB.getIncomeInflationRate())

  private static acceptOfferTx = maybeTransaction('acceptTradeOffer', async (client, userId: number, offerId: number, incomeRate: number): Promise<{ ok: true } | { ok: false; reason: 'gone' | 'banned' | 'unavailable' }> => {
    const refuse = (reason: 'gone' | 'banned' | 'unavailable') => ({ ok: false as const, reason });
    const mine = and(eq(tradeOffers.id, offerId), eq(tradeOffers.toUserId, userId), waitingOffer());
    const [found] = await client.select({ listingId: tradeOffers.listingId }).from(tradeOffers).where(mine);
    if (!found) return refuse('gone');
    const listing = found.listingId === null ? null : await lockListing(client, found.listingId);
    if (found.listingId !== null && !listing) return refuse('gone');
    const [offer] = await client.select().from(tradeOffers).where(mine).for('update');
    if (!offer) return refuse('gone');

    if ((await playerState(client, userId)).isBanned) return refuse('banned');
    if ((await playerState(client, offer.fromUserId)).isBanned) return refuse('gone');

    const items = await client.select().from(tradeOfferItems).where(eq(tradeOfferItems.offerId, offerId)).orderBy(asc(tradeOfferItems.id));
    const [theirs, ours] = [items.filter(i => i.side === 'from'), items.filter(i => i.side === 'to')];
    // nobody wrote a match, so it only stands while the listing still asks for it
    if (offer.kind === 'match' && !(listing && await allowsAtOnce(client, listing, ours, theirs))) return refuse('gone');
    if (!(await hasAll(client, offer.fromUserId, theirs, true)) || !(await hasAll(client, userId, ours, true))) return refuse('unavailable');

    await client.update(tradeOffers).set({ status: 'accepted', answeredAt: new Date() }).where(eq(tradeOffers.id, offerId));
    const gains = await settle(client, offer.fromUserId, theirs, userId, ours, offer.listingId, incomeRate);
    await client.update(tradeOffers).set({ gains }).where(eq(tradeOffers.id, offerId));
    return { ok: true };
  })

  static declineOffer = maybeTransaction('declineTradeOffer', async (client, userId: number, offerId: number): Promise<boolean> => {
    const now = new Date();
    const declined = await client.update(tradeOffers)
      // the owner of a listing never wrote its matches, so there's nobody to tell
      .set({ status: 'declined', answeredAt: now, answerNotifiedAt: sql`CASE WHEN ${tradeOffers.kind} = 'match' THEN now() END` })
      .where(and(eq(tradeOffers.id, offerId), eq(tradeOffers.toUserId, userId), waitingOffer())).returning({ id: tradeOffers.id });
    return declined.length > 0;
  })

  static cancelOffer = maybeTransaction('cancelTradeOffer', async (client, userId: number, offerId: number): Promise<boolean> =>
    (await cancelOffers(client, and(eq(tradeOffers.id, offerId), eq(tradeOffers.fromUserId, userId))!).returning({ id: tradeOffers.id })).length > 0)

  static offersWithClient = async (client: DrizzleClient, userId: number, box: 'received' | 'sent', { limit, offset }: { limit: number; offset: number }) => {
    const [mine, other] = box === 'received' ? [tradeOffers.toUserId, tradeOffers.fromUserId] : [tradeOffers.fromUserId, tradeOffers.toUserId];
    // what the bot suggested in someone's name only shows once it became a trade
    const where = and(eq(mine, userId), box === 'sent' ? or(ne(tradeOffers.kind, 'match'), eq(tradeOffers.status, 'accepted')) : undefined);
    const rows = await client.select({
      id: tradeOffers.id, listingId: tradeOffers.listingId, previousOfferId: tradeOffers.previousOfferId, kind: tradeOffers.kind, status: tradeOffers.status,
      expiresAt: tradeOffers.expiresAt, createdAt: tradeOffers.createdAt, otherUserId: other, otherName: users.displayName, otherAvatar: users.avatarUrl,
    }).from(tradeOffers).innerJoin(users, eq(users.id, other)).where(where)
      .orderBy(desc(eq(tradeOffers.status, 'waiting')), desc(tradeOffers.id)).limit(limit).offset(offset);
    const sideOf = await offerItems(client, rows.map(r => r.id));
    return { rows: rows.map(r => ({ ...r, from: sideOf(r.id, 'from'), to: sideOf(r.id, 'to') })), total: await client.$count(tradeOffers, where) };
  }

  static getOffers = maybeTransaction('getTradeOffers', (client, userId: number, box: 'received' | 'sent', page: { limit: number; offset: number }) => TradeMarketDB.offersWithClient(client, userId, box, page))

  // whoever shows it to a player checks that it's theirs
  static getOffer = maybeTransaction('getTradeOffer', async (client, offerId: number) => {
    const [from, to] = [alias(users, 'fromUser'), alias(users, 'toUser')];
    const [row] = await client.select({
      offer: tradeOffers, givesTroco: tradeListings.givesTroco,
      from: { id: from.id, name: from.displayName, avatarUrl: from.avatarUrl }, to: { id: to.id, name: to.displayName, avatarUrl: to.avatarUrl },
    }).from(tradeOffers).innerJoin(from, eq(from.id, tradeOffers.fromUserId)).innerJoin(to, eq(to.id, tradeOffers.toUserId))
      .leftJoin(tradeListings, eq(tradeListings.id, tradeOffers.listingId)).where(eq(tradeOffers.id, offerId));
    if (!row) return null;
    const sideOf = await offerItems(client, [offerId]);
    return {
      ...row.offer, gains: row.offer.gains as TradeGains | null, givesTroco: !!row.givesTroco,
      from: { ...row.from, items: sideOf(offerId, 'from') }, to: { ...row.to, items: sideOf(offerId, 'to') },
    };
  })

  static countWaiting = maybeTransaction('countWaitingTradeOffers', async (client, userId: number): Promise<number> =>
    client.$count(tradeOffers, and(eq(tradeOffers.toUserId, userId), waitingOffer())))

  // ids of the offers nobody was told about yet, and of the answers
  static getUnsent = maybeTransaction('getUnsentTradeMessages', async (client, limit: number): Promise<{ offers: number[]; answers: number[] }> => {
    const ids = async (where: ReturnType<typeof unsentAnswer>) => (await client.select({ id: tradeOffers.id }).from(tradeOffers).where(where).orderBy(asc(tradeOffers.id)).limit(limit)).map(o => o.id);
    return { offers: await ids(unsentOffer()), answers: await ids(unsentAnswer()) };
  })

  // true for only one of the sweeps that ask, so a slow one and the next never send the same message
  static claimMessage = maybeTransaction('claimTradeMessage', async (client, offerId: number, what: 'offer' | 'answer'): Promise<boolean> => {
    const [sent, unsent] = what === 'offer' ? [{ notifiedAt: new Date() }, unsentOffer()] : [{ answerNotifiedAt: new Date() }, unsentAnswer()];
    return (await client.update(tradeOffers).set(sent).where(and(eq(tradeOffers.id, offerId), unsent)).returning({ id: tradeOffers.id })).length > 0;
  })

  // listings that give something from my wishlist and take something of mine
  static marketWithClient = async (client: DrizzleClient, userId: number, { limit, offset }: { limit: number; offset: number }): Promise<MarketRow[]> =>
    (await client.execute<MarketRow>(marketPage(userId, limit, offset))).rows;

  static getMarket = maybeTransaction('getTradeMarket', (client, userId: number, page: { limit: number; offset: number }) => TradeMarketDB.marketWithClient(client, userId, page))

  // the rest i could answer, looking at `limit` listings at a time. next is where to continue, null at the end
  static otherListingsWithClient = async (client: DrizzleClient, userId: number, { before, limit }: { before?: number; limit: number }): Promise<{ rows: MarketRow[]; next: number | null }> => {
    const ids = (await client.execute<{ id: number }>(listingWindow(userId, before, limit))).rows.map(r => r.id);
    if (ids.length === 0) return { rows: [], next: null };
    return { rows: (await client.execute<MarketRow>(otherListings(userId, ids))).rows, next: ids.length < limit ? null : ids.at(-1)! };
  }

  static getOtherListings = maybeTransaction('getOtherTradeListings', (client, userId: number, window: { before?: number; limit: number }) => TradeMarketDB.otherListingsWithClient(client, userId, window))

  static openListingIds = maybeTransaction('openTradeListingIds', async (client): Promise<number[]> =>
    (await client.select({ id: tradeListings.id }).from(tradeListings).where(openListing()).orderBy(asc(tradeListings.id))).map(l => l.id))

  // offers the listing's exact terms to the players who fit best. returns how many
  static createMatches = maybeTransaction('createTradeMatches', async (client, listingId: number): Promise<number> => {
    // ponytail: one lock for every match, so the daily limits hold. per player if publishing ever waits on it
    await client.execute(sql`SELECT pg_advisory_xact_lock(hashtext('trade_matches'))`);
    const [listing] = await withItems(client, await client.select().from(tradeListings).where(and(eq(tradeListings.id, listingId), openListing())));
    if (!listing) return 0;
    const owner = await playerState(client, listing.userId);
    if (owner.isBanned || owner.privacyMode || !(await hasAll(client, listing.userId, listing.give, true))) return 0;

    const now = Date.now();
    const people = (await client.execute<{ userId: number }>(matchCandidates(listing, new Date(now - LISTING_DAYS * DAY_MS), new Date(now - DAY_MS), MATCH_MESSAGES_PER_DAY, MATCH_CANDIDATES))).rows.map(r => r.userId);
    if (people.length === 0) return 0;

    type Row = RankedItem & { userId: number };
    const chosen = sql`SELECT unnest(ARRAY[${sql.join(people, sql`, `)}]::int[]) AS "userId"`;
    const answers = Map.groupBy((await client.execute<Row & { option: number; position: number }>(answersFrom(listing, chosen))).rows.sort((a, b) => a.position - b.position), r => r.userId);
    const wanted = Map.groupBy((await client.execute<Row>(wantedBy(listing, chosen))).rows, r => r.userId);

    let made = 0;
    for (const userId of people) {
      const theirs = answers.get(userId) ?? [];
      const options = [...Map.groupBy(theirs.filter(a => a.option > 0), a => a.option).values(), ...theirs.filter(a => a.option === 0).map(a => [a])];
      const pair = listing.givesTroco ? pairUp(options, wanted.get(userId) ?? []) : options[0] && { given: options[0], picked: listing.give };
      if (!pair) continue;
      await insertOffer(client, { fromUserId: listing.userId, toUserId: userId, listingId, kind: 'match', expiresAt: new Date(now + OFFER_DAYS * DAY_MS) }, pair.picked, pair.given);
      if (++made === MATCHES_PER_CHECK) break;
    }
    return made;
  })

  static expireOld = maybeTransaction('expireTrades', async (client) => {
    const now = new Date();
    const listings = await client.update(tradeListings).set({ status: 'expired' }).where(and(eq(tradeListings.status, 'open'), lte(tradeListings.expiresAt, now))).returning({ id: tradeListings.id });
    if (listings.length) await cancelOffers(client, inArray(tradeOffers.listingId, listings.map(l => l.id)));
    await client.update(tradeOffers).set({ status: 'expired' }).where(and(eq(tradeOffers.status, 'waiting'), lte(tradeOffers.expiresAt, now)));
  })
}
