import { and, desc, eq, ne, or, sql } from "drizzle-orm";
import { maybeTransaction, type DrizzleClient } from "./decorators";
import { tradeOffers } from "./schemas/tradeMarket";
import { copiesOf, TradeMarketDB, waitingOffer, type Listing } from "./tradeMarket";
import { answersFrom, holders, itemCategories, itemPage, itemsByIds, marketOf, partner, trocoPreviews, wishedPage, type Holder, type ItemCategory, type ItemFilter, type ItemSource, type ItemWhere, type MarketRow, type TradeCard, type WishedRow } from "./tradeQueries";
import { itemKey, type TradeItem } from "./tradeRules";

// the market as the mini app draws it: names, images and how many there are. nothing here changes anything
const SHOWN = 3;

export type PickableCard = TradeCard & { owned: number; wished: boolean };
export type CountedCard = TradeCard & { count: number };
export type Page = { limit: number; offset: number };
type Preview = { items: CountedCard[]; total: number | null };
export type MarketCard = MarketRow & { give: Preview; receive: Preview };

async function itemsOf(client: DrizzleClient, source: ItemSource, filter: ItemFilter): Promise<{ rows: PickableCard[]; total: number }> {
  if (source === 'everything' && !filter.query) return { rows: [], total: 0 };
  const { rows } = await client.execute<PickableCard & { total: number }>(itemPage(source, filter));
  return { rows, total: rows[0]?.total ?? 0 };
}

const once = ({ rows, total }: { rows: PickableCard[]; total: number }): Preview => ({ items: rows.map(r => ({ ...r, count: 1 })), total });

// an item deleted meanwhile is left out
async function describer(client: DrizzleClient, items: TradeItem[]) {
  const rows = items.length ? (await client.execute<TradeCard>(itemsByIds([...new Map(items.map(i => [itemKey(i), i])).values()]))).rows : [];
  const byKey = new Map(rows.map(r => [itemKey(r), r]));
  return (some: TradeItem[]): CountedCard[] => some.flatMap(i => {
    const card = byKey.get(itemKey(i));
    return card ? { ...card, count: i.count } : [];
  });
}

async function withPreviews(client: DrizzleClient, userId: number, rows: MarketRow[]): Promise<MarketCard[]> {
  const listings = await TradeMarketDB.listingsWithClient(client, rows.map(r => r.listingId));
  const owners = new Map(rows.filter(r => listings.find(l => l.id === r.listingId)?.givesTroco).map(r => [r.userId, r]));
  const trocos = Map.groupBy(owners.size ? (await client.execute<TradeCard & { owner: number; total: number }>(trocoPreviews(userId, [...owners.values()]))).rows : [], r => r.owner);
  const answers = new Map<number, TradeItem[]>();
  for (const { id, userId: owner, ...terms } of listings) {
    const mine = (await client.execute<TradeItem & { option: number; position: number }>(answersFrom({ id, userId: owner, ...terms }, sql`SELECT ${userId}::int AS "userId"`))).rows;
    // the sets it asks for come before the wishlist
    mine.sort((a, b) => Number(a.option === 0) - Number(b.option === 0) || a.option - b.option || a.position - b.position);
    // one that fits two of the options is still one picture
    answers.set(id, mine.filter((a, i) => mine.findIndex(b => itemKey(b) === itemKey(a)) === i));
  }
  const describe = await describer(client, [...listings.flatMap(l => l.give), ...[...answers.values()].flatMap(a => a.slice(0, SHOWN))]);
  return rows.flatMap(row => {
    const listing = listings.find(l => l.id === row.listingId);
    if (!listing) return [];
    return {
      ...row,
      give: { items: describe(answers.get(row.listingId)!.slice(0, SHOWN)), total: row.gives },
      receive: listing.givesTroco ? { items: (trocos.get(row.userId) ?? []).map(i => ({ ...i, count: 1 })), total: trocos.get(row.userId)?.[0]?.total ?? 0 } : { items: describe(listing.give), total: null },
    };
  });
}

async function describeListings(client: DrizzleClient, listings: Listing[]) {
  const describe = await describer(client, listings.flatMap(l => [...l.give, ...l.options.flat()]));
  return listings.map(l => ({ ...l, give: describe(l.give), options: l.options.map(describe) }));
}

const waitingFrom = (userId: number, partnerId: number) => and(eq(tradeOffers.fromUserId, partnerId), eq(tradeOffers.toUserId, userId), waitingOffer());

// whoever hides from everyone can still be answered while an offer of theirs waits
async function partnerOf(client: DrizzleClient, userId: number, partnerId: number) {
  const found = (await client.execute<{ id: number; name: string; avatarUrl: string; reachable: boolean }>(partner(userId, partnerId))).rows[0];
  if (!found || partnerId === userId) return null;
  if (!found.reachable && await client.$count(tradeOffers, waitingFrom(userId, partnerId)) === 0) return null;
  const { reachable, ...rest } = found;
  return rest;
}

export class TradeBrowseDB {
  static getItems = maybeTransaction('getTradeItems', (client, source: ItemSource, filter: ItemFilter) => itemsOf(client, source, filter))

  static getItemCategories = maybeTransaction('getTradeItemCategories', async (client, source: ItemSource, where: Omit<ItemWhere, 'category'>): Promise<ItemCategory[]> =>
    source === 'everything' && !where.query ? [] : (await client.execute<ItemCategory>(itemCategories(source, where))).rows)

  static getMarket = maybeTransaction('browseTradeMarket', async (client, userId: number, page: Page): Promise<MarketCard[]> =>
    withPreviews(client, userId, await TradeMarketDB.marketWithClient(client, userId, page)))

  // what i want and could get now, an item at a time, each with the listing it comes from
  static getWished = maybeTransaction('browseWishedTrades', async (client, userId: number, page: Page) => {
    const { rows } = await client.execute<WishedRow>(wishedPage(userId, page.limit, page.offset));
    const listings = rows.length ? await withPreviews(client, userId, (await client.execute<MarketRow>(marketOf(userId, [...new Set(rows.map(r => r.listingId))]))).rows) : [];
    return { total: rows[0]?.total ?? 0, rows: rows.flatMap(({ total, listingId, ...item }) => {
      const from = listings.find(l => l.listingId === listingId);
      return from ? { ...item, from } : [];
    }) };
  })

  static getOthers = maybeTransaction('browseOtherTradeListings', async (client, userId: number, window: { before?: number; limit: number }) => {
    const { rows, next } = await TradeMarketDB.otherListingsWithClient(client, userId, window);
    return { rows: await withPreviews(client, userId, rows), next };
  })

  static whoHas = maybeTransaction('whoHasTradeItem', async (client, userId: number, item: Pick<TradeItem, 'cardId' | 'entryId'>, { limit, offset }: Page) => {
    const { rows } = await client.execute<Holder>(holders(userId, item, limit, offset));
    return { rows, total: rows[0]?.total ?? 0 };
  })

  static canTrade = maybeTransaction('canTradeWith', async (client, userId: number, partnerId: number): Promise<boolean> =>
    (await partnerOf(client, userId, partnerId)) !== null)

  // what the trade screen opens with: from a listing, from an offer i received, or only a player
  static getTrade = maybeTransaction('getTradeWith', async (client, userId: number, about: { partnerId?: number; listingId?: number; offerId?: number; want?: Pick<TradeItem, 'cardId' | 'entryId'>[]; give?: Pick<TradeItem, 'cardId' | 'entryId'>[] }) => {
    const offer = about.offerId === undefined ? null : (await client.select().from(tradeOffers).where(and(eq(tradeOffers.id, about.offerId), eq(tradeOffers.toUserId, userId), waitingOffer())))[0];
    if (offer === undefined) return null;
    const listingId = offer?.listingId ?? about.listingId;
    const listing = listingId == null ? null : (await TradeMarketDB.listingsWithClient(client, [listingId]))[0];
    // the link of a listing that closed says so instead of opening something else
    if (listing === undefined) return null;
    // an offer about my own listing is still a trade with whoever sent it
    const theirs = listing && listing.userId !== userId ? listing : null;
    const partnerId = offer?.fromUserId ?? theirs?.userId ?? about.partnerId;
    const other = partnerId === undefined ? null : await partnerOf(client, userId, partnerId);
    if (!other) return null;

    const sideOf = offer ? await TradeMarketDB.offerItemsWithClient(client, [offer.id]) : null;
    const [from, to] = offer ? [sideOf!(offer.id, 'from'), sideOf!(offer.id, 'to')] : [[], []];
    // what they came for and what they came with, if whoever has it still has it up for trade
    const stillThere = async (owner: number, asked: Pick<TradeItem, 'cardId' | 'entryId'>[] = []) => {
      const tradable = asked.length ? await copiesOf(client, owner, asked, { onlyTradable: true }) : () => 0;
      return asked.filter(tradable).map(({ cardId, entryId }) => ({ cardId, entryId, count: 1 }));
    };
    const [wanted, given] = [await stillThere(other.id, about.want), await stillThere(userId, about.give)];
    const items = [...wanted, ...given, ...(theirs ? [...theirs.give, ...theirs.options.flat()] : []), ...from, ...to];
    const describe = await describer(client, items);
    const owned = await copiesOf(client, userId, [...given, ...(theirs?.options.flat() ?? []), ...to]);
    const mine = (some: TradeItem[]) => describe(some).map(i => ({ ...i, owned: owned(i) }));
    const theirCopies = await copiesOf(client, other.id, [...wanted, ...(theirs?.give ?? []), ...from]);
    const ofTheirs = (some: TradeItem[]) => describe(some).map(i => ({ ...i, owned: theirCopies(i) }));
    return {
      partner: other,
      want: ofTheirs(wanted),
      give: mine(given),
      listing: theirs && { id: theirs.id, wantsWishlist: theirs.wantsWishlist, give: theirs.givesTroco ? null : ofTheirs(theirs.give), options: theirs.options.map(mine) },
      offer: offer && { id: offer.id, kind: offer.kind, theirs: ofTheirs(from), mine: mine(to) },
    };
  })

  static getListings = maybeTransaction('browseMyTradeListings', async (client, userId: number) =>
    describeListings(client, await TradeMarketDB.myListingsWithClient(client, userId)))

  // the rows for "my whole wishlist" and "my whole troco list"
  static getShelf = maybeTransaction('getTradeShelf', async (client, userId: number) => ({
    troco: once(await itemsOf(client, { troco: userId }, { limit: SHOWN, offset: 0 })),
    wishlist: once(await itemsOf(client, { wishlist: userId }, { limit: SHOWN, offset: 0 })),
  }))

  // one of my offers, whichever side i'm on and however it ended. `owned` is what i have of what i give
  static getOffer = maybeTransaction('browseTradeOffer', async (client, userId: number, id: number) => {
    for (const box of ['received', 'sent'] as const) {
      const [row] = (await TradeMarketDB.offersWithClient(client, userId, box, { limit: 1, offset: 0, id })).rows;
      if (!row) continue;
      const [mine, theirs] = box === 'received' ? [row.to, row.from] : [row.from, row.to];
      const [describe, owned] = [await describer(client, [...mine, ...theirs]), await copiesOf(client, userId, mine)];
      return { ...row, box, mine: describe(mine).map(i => ({ ...i, owned: owned(i) })), theirs: describe(theirs) };
    }
    return null;
  })

  // the newest one waiting for an answer between two players
  static waitingBetween = maybeTransaction('waitingTradeOfferBetween', async (client, userId: number, otherId: number): Promise<number | null> => {
    // what the bot suggested shows only to who can still say yes to it
    const [row] = await client.select({ id: tradeOffers.id }).from(tradeOffers).where(and(waitingOffer(), or(and(eq(tradeOffers.toUserId, userId), eq(tradeOffers.fromUserId, otherId)),
      and(eq(tradeOffers.fromUserId, userId), eq(tradeOffers.toUserId, otherId), ne(tradeOffers.kind, 'match'))))).orderBy(desc(tradeOffers.id)).limit(1);
    return row?.id ?? null;
  })

  static getOffers = maybeTransaction('browseTradeOffers', async (client, userId: number, box: 'received' | 'sent', page: Page) => {
    const { rows, total } = await TradeMarketDB.offersWithClient(client, userId, box, page);
    const describe = await describer(client, rows.flatMap(r => [...r.from, ...r.to]));
    return { rows: rows.map(r => ({ ...r, from: describe(r.from), to: describe(r.to) })), total };
  })
}
