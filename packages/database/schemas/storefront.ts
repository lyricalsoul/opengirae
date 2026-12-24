import { sql } from "drizzle-orm";
import { check, integer, pgTable, timestamp, unique } from "drizzle-orm/pg-core";
import { users } from "./users";
import { cards } from "./cards";
import { discotecaEntries } from "./discoteca";

// singleton - one row, refreshed in place every 6h by CronJobs.runStorefrontRefresh
export const storefront = pgTable("storefront", {
  id: integer().primaryKey().generatedAlwaysAsIdentity(),
  cardIds: integer().array().notNull(),
  entryIds: integer().array().notNull().default([]),
  refreshedAt: timestamp().notNull().defaultNow(),
});

// one of each per rotation guard - wiped wholesale on every refresh, so this only
// ever holds rows for the current rotation, not an ever-growing purchase log
export const storefrontPurchases = pgTable("storefront_purchases", {
  id: integer().primaryKey().generatedAlwaysAsIdentity(),
  userId: integer().notNull().references(() => users.id),
  // one of the two
  cardId: integer().references(() => cards.id),
  entryId: integer().references(() => discotecaEntries.id),
  storefrontId: integer().notNull().references(() => storefront.id),
  createdAt: timestamp().notNull().defaultNow(),
}, (t) => [
  unique().on(t.userId, t.cardId, t.storefrontId),
  unique().on(t.userId, t.entryId, t.storefrontId),
  check("storefront_purchases_one_target", sql`num_nonnulls(${t.cardId}, ${t.entryId}) = 1`),
]);
