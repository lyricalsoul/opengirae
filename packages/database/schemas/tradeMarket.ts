import { type AnyPgColumn, boolean, check, index, integer, jsonb, pgEnum, pgTable, timestamp, unique, uniqueIndex } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { cards } from "./cards";
import { discotecaEntries } from "./discoteca";
import { users } from "./users";

export const tradeListingStatus = pgEnum("trade_listing_status", ["open", "traded", "cancelled", "expired"]);
export const tradeOfferStatus = pgEnum("trade_offer_status", ["waiting", "accepted", "declined", "countered", "cancelled", "expired"]);
// match: suggested by the bot. direct: a listing accepted at once, already settled when the row is created
export const tradeOfferKind = pgEnum("trade_offer_kind", ["offer", "match", "direct"]);
export const tradeSide = pgEnum("trade_side", ["from", "to"]);

export const tradeListings = pgTable("trade_listings", {
  id: integer().primaryKey().generatedAlwaysAsIdentity(),
  userId: integer().notNull().references(() => users.id),
  // gives anything on the player's troco list, so there are no items with option 0
  givesTroco: boolean().notNull().default(true),
  // also wants any one item of the player's wishlist
  wantsWishlist: boolean().notNull().default(false),
  status: tradeListingStatus().notNull().default("open"),
  expiresAt: timestamp().notNull(),
  createdAt: timestamp().notNull().defaultNow(),
}, (t) => [
  index("trade_listings_open_idx").on(t.userId).where(sql`${t.status} = 'open'`),
  uniqueIndex("trade_listings_one_wishlist_idx").on(t.userId).where(sql`${t.status} = 'open' AND ${t.wantsWishlist}`),
]);

// no cascade from cards and entries: a listing that loses an item would ask for less, see tradeCleanup.ts
const tradedItem = {
  cardId: integer().references(() => cards.id),
  entryId: integer().references(() => discotecaEntries.id),
  count: integer().notNull(),
};

export const tradeListingItems = pgTable("trade_listing_items", {
  id: integer().primaryKey().generatedAlwaysAsIdentity(),
  listingId: integer().notNull().references(() => tradeListings.id, { onDelete: "cascade" }),
  // 0 is what the owner gives, 1 to 3 are the alternatives they want
  option: integer().notNull(),
  ...tradedItem,
}, (t) => [
  unique("trade_listing_items_unique").on(t.listingId, t.option, t.cardId, t.entryId).nullsNotDistinct(),
  index("trade_listing_items_card_idx").on(t.cardId).where(sql`${t.cardId} IS NOT NULL`),
  index("trade_listing_items_entry_idx").on(t.entryId).where(sql`${t.entryId} IS NOT NULL`),
  check("trade_listing_items_one_item", sql`num_nonnulls(${t.cardId}, ${t.entryId}) = 1`),
  check("trade_listing_items_count", sql`${t.count} BETWEEN 1 AND 10`),
  check("trade_listing_items_option", sql`${t.option} BETWEEN 0 AND 3`),
]);

export const tradeOffers = pgTable("trade_offers", {
  id: integer().primaryKey().generatedAlwaysAsIdentity(),
  fromUserId: integer().notNull().references(() => users.id),
  toUserId: integer().notNull().references(() => users.id),
  listingId: integer().references(() => tradeListings.id, { onDelete: "cascade" }),
  // the offer this one counters
  previousOfferId: integer().references((): AnyPgColumn => tradeOffers.id, { onDelete: "set null" }),
  kind: tradeOfferKind().notNull().default("offer"),
  status: tradeOfferStatus().notNull().default("waiting"),
  expiresAt: timestamp().notNull(),
  createdAt: timestamp().notNull().defaultNow(),
  answeredAt: timestamp(),
  // when each message went out, or when we decided there wouldn't be one
  notifiedAt: timestamp(),
  answerNotifiedAt: timestamp(),
  // what each player gained, for the messages and hooks that run after the trade
  gains: jsonb(),
}, (t) => [
  index("trade_offers_to_idx").on(t.toUserId, t.id),
  index("trade_offers_from_idx").on(t.fromUserId, t.id),
  uniqueIndex("trade_offers_match_idx").on(t.listingId, t.toUserId).where(sql`${t.kind} = 'match'`),
  index("trade_offers_waiting_idx").on(t.listingId).where(sql`${t.status} = 'waiting'`),
  index("trade_offers_unsent_idx").on(t.id).where(sql`${t.notifiedAt} IS NULL`),
  index("trade_offers_unsent_answer_idx").on(t.id).where(sql`${t.status} IN ('accepted', 'declined') AND ${t.answerNotifiedAt} IS NULL`),
  check("trade_offers_two_players", sql`${t.fromUserId} <> ${t.toUserId}`),
]);

export const tradeOfferItems = pgTable("trade_offer_items", {
  id: integer().primaryKey().generatedAlwaysAsIdentity(),
  offerId: integer().notNull().references(() => tradeOffers.id, { onDelete: "cascade" }),
  // who gives it
  side: tradeSide().notNull(),
  ...tradedItem,
}, (t) => [
  unique("trade_offer_items_unique").on(t.offerId, t.side, t.cardId, t.entryId).nullsNotDistinct(),
  index("trade_offer_items_card_idx").on(t.cardId).where(sql`${t.cardId} IS NOT NULL`),
  index("trade_offer_items_entry_idx").on(t.entryId).where(sql`${t.entryId} IS NOT NULL`),
  check("trade_offer_items_one_item", sql`num_nonnulls(${t.cardId}, ${t.entryId}) = 1`),
  check("trade_offer_items_count", sql`${t.count} BETWEEN 1 AND 10`),
]);
