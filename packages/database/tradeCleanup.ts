import { and, eq, exists, inArray, sql, type SQL } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import type { DrizzleClient } from "./decorators";
import { tradeListingItems, tradeListings, tradeOfferItems, tradeOffers } from "./schemas/tradeMarket";

// only schemas here: cards.ts and users.ts import this file, and tradeMarket.ts imports them

const closeListings = (client: DrizzleClient, where: SQL) =>
  client.update(tradeListings).set({ status: 'cancelled' }).where(and(eq(tradeListings.status, 'open'), where));
export const cancelOffers = (client: DrizzleClient, where: SQL) =>
  client.update(tradeOffers).set({ status: 'cancelled' }).where(and(eq(tradeOffers.status, 'waiting'), where));

// waiting offers on a listing go with it
async function closeWith(client: DrizzleClient, listingIds: SQL, offerIds: SQL) {
  await cancelOffers(client, sql`(${tradeOffers.id} IN (${offerIds}) OR ${tradeOffers.listingId} IN (${listingIds}))`);
  await closeListings(client, sql`${tradeListings.id} IN (${listingIds})`);
}

export async function forgetCard(client: DrizzleClient, cardId: number) {
  await closeWith(client,
    sql`SELECT "listingId" FROM trade_listing_items WHERE "cardId" = ${cardId}`,
    sql`SELECT "offerId" FROM trade_offer_items WHERE "cardId" = ${cardId}`);
  await client.delete(tradeListingItems).where(eq(tradeListingItems.cardId, cardId));
  await client.delete(tradeOfferItems).where(eq(tradeOfferItems.cardId, cardId));
}

export async function replaceCard(client: DrizzleClient, sourceId: number, targetId: number) {
  // one that mentions both would trade a card for itself, or ask for it twice
  await closeWith(client,
    sql`SELECT a."listingId" FROM trade_listing_items a JOIN trade_listing_items b USING ("listingId") WHERE a."cardId" = ${sourceId} AND b."cardId" = ${targetId}`,
    sql`SELECT a."offerId" FROM trade_offer_items a JOIN trade_offer_items b USING ("offerId") WHERE a."cardId" = ${sourceId} AND b."cardId" = ${targetId}`);

  const listed = alias(tradeListingItems, 'listed');
  await client.delete(tradeListingItems).where(and(eq(tradeListingItems.cardId, sourceId), exists(
    client.select({ x: sql`1` }).from(listed).where(and(eq(listed.listingId, tradeListingItems.listingId), eq(listed.option, tradeListingItems.option), eq(listed.cardId, targetId))))));
  await client.update(tradeListingItems).set({ cardId: targetId }).where(eq(tradeListingItems.cardId, sourceId));

  const offered = alias(tradeOfferItems, 'offered');
  await client.delete(tradeOfferItems).where(and(eq(tradeOfferItems.cardId, sourceId), exists(
    client.select({ x: sql`1` }).from(offered).where(and(eq(offered.offerId, tradeOfferItems.offerId), eq(offered.side, tradeOfferItems.side), eq(offered.cardId, targetId))))));
  await client.update(tradeOfferItems).set({ cardId: targetId }).where(eq(tradeOfferItems.cardId, sourceId));
}

export const closeForUsers = (client: DrizzleClient, userIds: number[]) => closeWith(client,
  sql`SELECT id FROM trade_listings WHERE ${inArray(sql`"userId"`, userIds)}`,
  sql`SELECT id FROM trade_offers WHERE ${inArray(sql`"fromUserId"`, userIds)} OR ${inArray(sql`"toUserId"`, userIds)}`);

// the rows left are repointed by mergeUsers, through MERGE_PLAIN_REFS
export async function closeForMerge(client: DrizzleClient, mainUserId: number, secondaryUserId: number) {
  const both = [mainUserId, secondaryUserId];
  await client.delete(tradeOffers).where(and(inArray(tradeOffers.fromUserId, both), inArray(tradeOffers.toUserId, both)));
  await closeWith(client,
    sql`SELECT id FROM trade_listings WHERE "userId" = ${secondaryUserId}`,
    sql`SELECT id FROM trade_offers WHERE "fromUserId" = ${secondaryUserId} OR "toUserId" = ${secondaryUserId}`);
  // one match per listing and player
  await client.execute(sql`
    DELETE FROM trade_offers s WHERE s."toUserId" = ${secondaryUserId} AND s.kind = 'match'
      AND EXISTS (SELECT 1 FROM trade_offers m WHERE m."toUserId" = ${mainUserId} AND m.kind = 'match' AND m."listingId" = s."listingId")`);
}
