import { isBlocked } from "./blocks";
import { sql, type SQL } from "drizzle-orm";
import { unrevealedCards } from "./eventQueries";

// the sql behind the market pages and the matches. weight is the rarity's: the lower, the rarer

const KINDS = [
  { own: sql.raw('user_cards'), wish: sql.raw('wishlist'), item: sql.raw('cards'), id: sql.raw('"cardId"'), ids: sql.raw('k.id AS "cardId", NULL::int AS "entryId"') },
  { own: sql.raw('user_discoteca'), wish: sql.raw('discoteca_wishlist'), item: sql.raw('discoteca_entries'), id: sql.raw('"entryId"'), ids: sql.raw('NULL::int AS "cardId", k.id AS "entryId"') },
] as const;
// card ids and entry ids overlap, so each kind is its own query
const eachKind = (query: (kind: (typeof KINDS)[number]) => SQL) => sql.join(KINDS.map(query), sql` UNION ALL `);

const utc = (at: Date) => sql`${at.toISOString()}::timestamp`;

// does this player have the item of row i as trocável, with enough copies
const holds = (userId: SQL) => sql`(CASE WHEN i."cardId" IS NOT NULL
  THEN EXISTS (SELECT 1 FROM user_cards h WHERE h."userId" = ${userId} AND h."cardId" = i."cardId" AND h.tradable AND h.count >= i.count)
  ELSE EXISTS (SELECT 1 FROM user_discoteca h WHERE h."userId" = ${userId} AND h."entryId" = i."entryId" AND h.tradable AND h.count >= i.count) END)`;
const weightOf = sql`(SELECT r.weight FROM rarities r WHERE r.id = COALESCE((SELECT "rarityId" FROM cards WHERE id = i."cardId"), (SELECT "rarityId" FROM discoteca_entries WHERE id = i."entryId")))`;

// players this one can find: never themselves, nor their other accounts
const reachable = (userId: number) => sql`(NOT u."isBanned" AND NOT u."privacyMode" AND u.id <> ${userId} AND NOT ${isBlocked(sql`u.id`, userId)}
  AND (u."connectionId" IS NULL OR u."connectionId" IS DISTINCT FROM (SELECT "connectionId" FROM users WHERE id = ${userId})))`;
const isOpen = () => sql`(l.status = 'open' AND l."expiresAt" > ${utc(new Date())})`;
const visible = (userId: number) => sql`
  SELECT l.* FROM trade_listings l JOIN users u ON u.id = l."userId" WHERE ${isOpen()} AND ${reachable(userId)}`;

export type MarketRow = { listingId: number; userId: number; name: string; avatarUrl: string; receives: number; gives: number; even: boolean };

// materialized, or postgres works out the same step again for every row.
// receives: how many items of my wishlist the listing gives. gives: how many things i have that it accepts, a set counting as one.
// even: the rarities allow a trade the owner is likely to accept, so those come first
const marketRows = (userId: number, listings: SQL, only: SQL) => sql`
  WITH l AS MATERIALIZED (${listings}),
  owners AS (SELECT DISTINCT "userId" FROM l WHERE "givesTroco"),
  troco AS MATERIALIZED (
    SELECT "userId", SUM(n)::int AS n, MAX(weight) AS commonest FROM (${eachKind(k => sql`
      SELECT c."userId", COUNT(*) AS n, MAX(r.weight) AS weight FROM ${k.wish} w
      JOIN ${k.own} c ON c.${k.id} = w.${k.id} AND c.tradable JOIN owners o ON o."userId" = c."userId"
      JOIN ${k.item} k ON k.id = w.${k.id} JOIN rarities r ON r.id = k."rarityId"
      WHERE w."userId" = ${userId} GROUP BY c."userId"`)}) x GROUP BY "userId"),
  got AS MATERIALIZED (
    SELECT * FROM (
      SELECT l.id, l."userId", l."wantsWishlist", COALESCE(t.n, 0) AS n, t.commonest, false AS fixed FROM l LEFT JOIN troco t ON t."userId" = l."userId"
      WHERE l."givesTroco" AND (t.n > 0 OR ${sql.join(KINDS.map(k => sql`EXISTS (SELECT 1 FROM ${k.own} h WHERE h."userId" = l."userId" AND h.tradable)`), sql` OR `)})
      UNION ALL
      SELECT l.id, l."userId", l."wantsWishlist", (COUNT(*) FILTER (WHERE EXISTS (SELECT 1 FROM wishlist w WHERE w."userId" = ${userId} AND w."cardId" = i."cardId")
        OR EXISTS (SELECT 1 FROM discoteca_wishlist w WHERE w."userId" = ${userId} AND w."entryId" = i."entryId")))::int, NULL, true
      FROM l JOIN trade_listing_items i ON i."listingId" = l.id AND i.option = 0
      WHERE NOT l."givesTroco" GROUP BY l.id, l."userId", l."wantsWishlist" HAVING BOOL_AND(${holds(sql`l."userId"`)})
    ) g WHERE ${only}),
  wished AS MATERIALIZED (
    SELECT "userId", SUM(n)::int AS n, MIN(weight) AS rarest FROM (${eachKind(k => sql`
      SELECT w."userId", COUNT(*) AS n, MIN(r.weight) AS weight FROM (SELECT DISTINCT "userId" FROM got WHERE "wantsWishlist") g
      JOIN ${k.wish} w ON w."userId" = g."userId" JOIN ${k.own} c ON c."userId" = ${userId} AND c.${k.id} = w.${k.id} AND c.tradable
      JOIN ${k.item} k ON k.id = w.${k.id} JOIN rarities r ON r.id = k."rarityId" GROUP BY w."userId"`)}) x GROUP BY "userId"),
  sets AS MATERIALIZED (
    SELECT id, COUNT(*)::int AS n, MIN(rarest) AS rarest FROM (
      SELECT g.id, i.option, MIN(${weightOf}) AS rarest FROM got g JOIN trade_listing_items i ON i."listingId" = g.id AND i.option > 0
      GROUP BY g.id, i.option HAVING BOOL_AND(${holds(sql`${userId}`)})) x GROUP BY id)
  SELECT g.id AS "listingId", g."userId", u."displayName" AS name, u."avatarUrl", g.n AS receives, COALESCE(w.n, 0) + COALESCE(s.n, 0) AS gives,
    (g.n > 0 AND (g.fixed OR g.commonest >= LEAST(w.rarest, s.rarest))) AS "even"
  FROM got g JOIN users u ON u.id = g."userId"
  LEFT JOIN wished w ON w."userId" = g."userId" AND g."wantsWishlist" LEFT JOIN sets s ON s.id = g.id
  WHERE COALESCE(w.n, 0) + COALESCE(s.n, 0) > 0`;

export const marketPage = (userId: number, limit: number, offset: number) => sql`
  ${marketRows(userId, visible(userId), sql`n > 0`)} ORDER BY "even" DESC, receives DESC, "listingId" DESC LIMIT ${limit} OFFSET ${offset}`;

export type WishedRow = TradeCard & { listingId: number; total: number };
// the same listings, one row for each item of my wishlist. an item in several comes from the one that fits best
export const wishedPage = (userId: number, limit: number, offset: number) => sql`${described(sql`
    WITH m AS MATERIALIZED (${marketRows(userId, visible(userId), sql`n > 0`)})
    SELECT o."cardId", o."entryId", o."listingId", COUNT(*) OVER ()::int AS total, ROW_NUMBER() OVER (ORDER BY o."even" DESC, o.position, o."cardId", o."entryId") AS at FROM (
      SELECT DISTINCT ON ("cardId", "entryId") * FROM (${eachKind(k => sql`
        SELECT ${k.ids}, w.position, m."listingId", m."even", m.gives FROM m JOIN trade_listings l ON l.id = m."listingId"
        JOIN ${k.wish} w ON w."userId" = ${userId} JOIN ${k.item} k ON k.id = w.${k.id}
        WHERE CASE WHEN l."givesTroco" THEN EXISTS (SELECT 1 FROM ${k.own} c WHERE c."userId" = l."userId" AND c.${k.id} = k.id AND c.tradable)
          ELSE EXISTS (SELECT 1 FROM trade_listing_items i WHERE i."listingId" = l.id AND i.option = 0 AND i.${k.id} = k.id) END`)}) x
      ORDER BY "cardId", "entryId", "even" DESC, gives DESC, "listingId" DESC) o
    ORDER BY at LIMIT ${limit} OFFSET ${offset}`)} ORDER BY x.at`;

export const listingWindow = (userId: number, before: number | undefined, limit: number) => sql`
  ${visible(userId)} ${before === undefined ? sql`` : sql`AND l.id < ${before}`} ORDER BY l.id DESC LIMIT ${limit}`;
// these listings, if i can still answer them
export const marketOf = (userId: number, ids: number[]) => marketRows(userId, sql`${visible(userId)} AND l.id IN (${sql.join(ids, sql`, `)})`, sql`n > 0`);
export const otherListings = (userId: number, window: number[]) => sql`
  ${marketRows(userId, sql`SELECT * FROM trade_listings WHERE id IN (${sql.join(window, sql`, `)})`, sql`true`)} AND g.n = 0 ORDER BY "listingId" DESC`;

type Terms = { id: number; userId: number; givesTroco: boolean; wantsWishlist: boolean };

// what each of these people has that the listing wants. option 0 is an item of the owner's wishlist
export const answersFrom = ({ id, userId, wantsWishlist }: Terms, people: SQL) => sql`
  SELECT p."userId", i.option, i."cardId", i."entryId", i.count, ${weightOf} AS weight, 0 AS position FROM (${people}) p JOIN trade_listing_items i ON i."listingId" = ${id} AND i.option > 0
  WHERE NOT EXISTS (SELECT 1 FROM trade_listing_items j WHERE j."listingId" = ${id} AND j.option = i.option AND NOT EXISTS (SELECT 1 FROM trade_listing_items i WHERE i.id = j.id AND ${holds(sql`p."userId"`)}))
  ${wantsWishlist ? sql`UNION ALL ${eachKind(k => sql`
    SELECT c."userId", 0, ${k.ids}, 1, r.weight, w.position FROM ${k.wish} w
    JOIN ${k.own} c ON c.${k.id} = w.${k.id} AND c.tradable JOIN (${people}) p ON p."userId" = c."userId"
    JOIN ${k.item} k ON k.id = w.${k.id} JOIN rarities r ON r.id = k."rarityId" WHERE w."userId" = ${userId}
      AND NOT EXISTS (SELECT 1 FROM trade_listing_items g WHERE g."listingId" = ${id} AND g.option = 0 AND g.${k.id} = w.${k.id})`)}` : sql``}`;

// what each of them wants, in their wishlist or their own listings, that this one gives
export const wantedBy = ({ id, userId, givesTroco }: Terms, people: SQL) => eachKind(k => sql`
  SELECT DISTINCT p."userId", ${k.ids}, 1 AS count, r.weight FROM (${people}) p
  JOIN LATERAL (
    SELECT ${k.id} AS id FROM ${k.wish} WHERE "userId" = p."userId"
    UNION ALL SELECT i.${k.id} FROM trade_listings l JOIN trade_listing_items i ON i."listingId" = l.id AND i.option > 0 WHERE l."userId" = p."userId" AND l.status = 'open' AND i.${k.id} IS NOT NULL
  ) w ON true
  JOIN ${givesTroco ? sql`${k.own} g ON g."userId" = ${userId} AND g.${k.id} = w.id AND g.tradable` : sql`trade_listing_items g ON g."listingId" = ${id} AND g.option = 0 AND g.${k.id} = w.id`}
  JOIN ${k.item} k ON k.id = w.id JOIN rarities r ON r.id = k."rarityId"`);

// best first: trades that can settle at once, then whoever wants the most
export const matchCandidates = (terms: Terms, since: Date, today: Date, perDay: number, limit: number) => sql`
  WITH people AS MATERIALIZED (
    SELECT DISTINCT v."userId" FROM (${visible(terms.userId)}) v
    WHERE NOT EXISTS (SELECT 1 FROM trade_offers o WHERE o."toUserId" = v."userId" AND o."fromUserId" = ${terms.userId} AND o.kind = 'match' AND o."createdAt" > ${utc(since)})
      AND (SELECT COUNT(*) FROM trade_offers o WHERE o."toUserId" = v."userId" AND o.kind = 'match' AND o."createdAt" > ${utc(today)}) < ${perDay}),
  has AS MATERIALIZED (SELECT "userId", MIN(weight) AS rarest FROM (${answersFrom(terms, sql`SELECT * FROM people`)}) a GROUP BY "userId"),
  wants AS MATERIALIZED (SELECT "userId", COUNT(*) AS n, MAX(weight) AS commonest FROM (${wantedBy(terms, sql`SELECT "userId" FROM has`)}) w GROUP BY "userId")
  SELECT "userId" FROM has JOIN wants USING ("userId") WHERE ${terms.givesTroco ? sql`commonest >= rarest` : sql`true`} ORDER BY n DESC, "userId" DESC LIMIT ${limit}`;

// owned: everything they have, up for trade or not
export type ItemSource = { troco: number } | { owned: number } | { wishlist: number } | 'everything';
// wishedBy marks what that player wants and puts it first
export type ItemWhere = { wishedBy?: number; onlyWished?: boolean; onlyCards?: boolean; onlyRepeated?: boolean; query?: string; category?: number | 'discoteca' };
export type ItemFilter = ItemWhere & { limit: number; offset: number };
export type TradeCard = {
  cardId: number | null; entryId: number | null; name: string; imageUrl: string | null;
  rarityName: string; rarityEmoji: string; weight: number; type: 'album' | 'single' | null; artistName: string | null;
};

// names and images for rows that have a "cardId" or an "entryId"
const described = (rows: SQL) => sql`
  SELECT x.*, COALESCE(c.name, e.name) AS name, COALESCE(c."imageUrl", e."artworkUrl") AS "imageUrl", r.name AS "rarityName", r.emoji AS "rarityEmoji", r.weight, e.type, a.name AS "artistName"
  FROM (${rows}) x LEFT JOIN cards c ON c.id = x."cardId" LEFT JOIN discoteca_entries e ON e.id = x."entryId" LEFT JOIN discoteca_artists a ON a.id = e."artistId"
  JOIN rarities r ON r.id = COALESCE(c."rarityId", e."rarityId")`;

export const itemsByIds = (items: { cardId: number | null; entryId: number | null }[]) =>
  described(sql`SELECT * FROM (VALUES ${sql.join(items.map(i => sql`(${i.cardId}::int, ${i.entryId}::int)`), sql`, `)}) v("cardId", "entryId")`);

const nameMatches = (column: SQL, query: string) => sql`immutable_unaccent(${column}) ILIKE immutable_unaccent(${`%${query.replace(/[\\%_]/g, '\\$&')}%`})`;

const itemRows = (source: ItemSource, { wishedBy, onlyWished, onlyCards, onlyRepeated, query, category }: ItemWhere) =>
  eachKind(k => {
    const hasCopies = source !== 'everything' && !('wishlist' in source);
    const isCards = k.item === KINDS[0].item;
    const wished = wishedBy === undefined ? sql`false` : sql`EXISTS (SELECT 1 FROM ${k.wish} m WHERE m."userId" = ${wishedBy} AND m.${k.id} = k.id)`;
    const matches = nameMatches(sql`k.name`, query ?? '');
    const where = [
      source === 'everything' ? (isCards ? sql`k.id NOT IN ${unrevealedCards()}` : sql`true`) : 'troco' in source ? sql`s."userId" = ${source.troco} AND s.tradable` : sql`s."userId" = ${'owned' in source ? source.owned : source.wishlist}`,
      ...(onlyWished ? [wished] : []),
      ...(onlyCards && !isCards ? [sql`false`] : []),
      ...(onlyRepeated && hasCopies ? [sql`s.count > 1`] : []),
      ...(category === undefined || (category === 'discoteca' && !isCards) ? [] : category === 'discoteca' || !isCards ? [sql`false`]
        : [sql`EXISTS (SELECT 1 FROM card_subcategories cs JOIN subcategories s2 ON s2.id = cs."subcategoryId" WHERE cs."cardId" = k.id AND s2."categoryId" = ${category})`]),
      ...(!query ? [] : isCards ? [matches] : [sql`(${matches} OR k."artistId" IN (SELECT id FROM discoteca_artists WHERE ${nameMatches(sql`name`, query)}))`]),
    ];
    const [owned, position] = source === 'everything' ? [sql`0`, sql`0`] : hasCopies ? [sql`s.count`, sql`0`] : [sql`0`, sql`s.position`];
    return sql`
      SELECT ${k.ids}, ${owned} AS owned, ${wished} AS wished, ${position} AS position, k.name AS "sortName", r.weight AS "sortWeight"
      FROM ${k.item} k JOIN rarities r ON r.id = k."rarityId" ${source === 'everything' ? sql`` : sql`JOIN ${hasCopies ? k.own : k.wish} s ON s.${k.id} = k.id`}
      WHERE ${sql.join(where, sql` AND `)}`;
  });

// names and images only for the rows of this page
export const itemPage = (source: ItemSource, { limit, offset, ...where }: ItemFilter) => sql`${described(sql`
    SELECT "cardId", "entryId", owned, wished, COUNT(*) OVER ()::int AS total, ROW_NUMBER() OVER (ORDER BY position, wished DESC, "sortWeight", "sortName", "cardId", "entryId") AS at
    FROM (${itemRows(source, where)}) i ORDER BY at LIMIT ${limit} OFFSET ${offset}`)} ORDER BY x.at`;

export type ItemCategory = { id: number | null; name: string | null; emoji: string | null; count: number };
// the categories a list has something of. the discoteca has none, so it comes last with a null id
export const itemCategories = (source: ItemSource, where: Omit<ItemWhere, 'category'>) => sql`
  WITH i AS MATERIALIZED (${itemRows(source, where)})
  SELECT c.id, c.name, c.emoji, n.count FROM (
    SELECT s."categoryId" AS id, COUNT(DISTINCT i."cardId")::int AS count FROM i JOIN card_subcategories cs ON cs."cardId" = i."cardId" JOIN subcategories s ON s.id = cs."subcategoryId" GROUP BY s."categoryId"
    UNION ALL SELECT NULL, COUNT(*)::int FROM i WHERE "entryId" IS NOT NULL
  ) n LEFT JOIN categories c ON c.id = n.id WHERE n.count > 0 AND NOT COALESCE(c."isHidden", false) ORDER BY c.id NULLS LAST`;

// three things to show from each list and how big it is, without sorting thousands of rows. what userId wants, or else whatever is there
export const trocoPreviews = (userId: number, owners: { userId: number; receives: number }[]) => described(sql`
  SELECT o.id AS owner, p.*, (SELECT SUM(n)::int FROM (${eachKind(k => sql`SELECT COUNT(*) AS n FROM ${k.own} WHERE "userId" = o.id AND tradable`)}) t) AS total
  FROM (VALUES ${sql.join(owners.map(o => sql`(${o.userId}::int, ${o.receives > 0}::boolean)`), sql`, `)}) o(id, wanted)
  JOIN LATERAL (
    (${eachKind(k => sql`(SELECT ${k.ids} FROM ${k.wish} k0 JOIN ${k.own} s ON s."userId" = o.id AND s.${k.id} = k0.${k.id} AND s.tradable JOIN ${k.item} k ON k.id = s.${k.id} WHERE o.wanted AND k0."userId" = ${userId} ORDER BY k0.position LIMIT 3)`)})
    UNION ALL
    (${eachKind(k => sql`(SELECT ${k.ids} FROM (SELECT ${k.id} AS id FROM ${k.own} WHERE NOT o.wanted AND "userId" = o.id AND tradable ORDER BY ${k.id} DESC LIMIT 3) k)`)})
    LIMIT 3) p ON true`);

export type Holder = { userId: number; name: string; avatarUrl: string; listingId: number | null; total: number };

// players with this item up for trade, whoever has a listing that gives it first
export function holders(userId: number, item: { cardId: number | null; entryId: number | null }, limit: number, offset: number) {
  const [k, id] = item.cardId !== null ? [KINDS[0], item.cardId] : [KINDS[1], item.entryId!];
  return sql`
    SELECT u.id AS "userId", u."displayName" AS name, u."avatarUrl", l.id AS "listingId", COUNT(*) OVER ()::int AS total
    FROM ${k.own} s JOIN users u ON u.id = s."userId"
    LEFT JOIN LATERAL (SELECT MAX(l.id) AS id FROM trade_listings l WHERE l."userId" = u.id AND ${isOpen()}
      AND (l."givesTroco" OR EXISTS (SELECT 1 FROM trade_listing_items i WHERE i."listingId" = l.id AND i.option = 0 AND i.${k.id} = ${id}))) l ON true
    WHERE s.${k.id} = ${id} AND s.tradable AND ${reachable(userId)}
    ORDER BY l.id DESC NULLS LAST, u.id DESC LIMIT ${limit} OFFSET ${offset}`;
}

export const partner = (userId: number, partnerId: number) => sql`SELECT u.id, u."displayName" AS name, u."avatarUrl", ${reachable(userId)} AS reachable FROM users u WHERE u.id = ${partnerId}`;
