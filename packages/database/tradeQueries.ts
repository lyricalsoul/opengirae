import { sql, type SQL } from "drizzle-orm";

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

// open listings this player may see: never their own, nor from their other accounts
const visible = (userId: number) => sql`
  SELECT l.* FROM trade_listings l JOIN users u ON u.id = l."userId"
  WHERE l.status = 'open' AND l."expiresAt" > ${utc(new Date())} AND NOT u."isBanned" AND NOT u."privacyMode" AND u.id <> ${userId}
    AND (u."connectionId" IS NULL OR u."connectionId" IS DISTINCT FROM (SELECT "connectionId" FROM users WHERE id = ${userId}))`;

export type MarketRow = { listingId: number; userId: number; name: string; avatarUrl: string; receives: number; gives: number; atOnce: boolean };

// materialized, or postgres works out the same step again for every row.
// receives: how many items of my wishlist the listing gives. gives: how many things i have that it accepts, a set counting as one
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
    (g.n > 0 AND (g.fixed OR g.commonest >= LEAST(w.rarest, s.rarest))) AS "atOnce"
  FROM got g JOIN users u ON u.id = g."userId"
  LEFT JOIN wished w ON w."userId" = g."userId" AND g."wantsWishlist" LEFT JOIN sets s ON s.id = g.id
  WHERE COALESCE(w.n, 0) + COALESCE(s.n, 0) > 0`;

export const marketPage = (userId: number, limit: number, offset: number) => sql`
  ${marketRows(userId, visible(userId), sql`n > 0`)} ORDER BY "atOnce" DESC, receives DESC, "listingId" DESC LIMIT ${limit} OFFSET ${offset}`;

export const listingWindow = (userId: number, before: number | undefined, limit: number) => sql`
  ${visible(userId)} ${before === undefined ? sql`` : sql`AND l.id < ${before}`} ORDER BY l.id DESC LIMIT ${limit}`;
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
    JOIN ${k.item} k ON k.id = w.${k.id} JOIN rarities r ON r.id = k."rarityId" WHERE w."userId" = ${userId}`)}` : sql``}`;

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
