import { pgTable, integer, boolean } from "drizzle-orm/pg-core";

// singleton row
export const settings = pgTable("settings", {
  id: integer().primaryKey().generatedAlwaysAsIdentity(),
  enableDiscoteca: boolean().notNull().default(true),
  enableTradeMarket: boolean().notNull().default(false),
  enablePrestige: boolean().notNull().default(false),
  enableWebSignUps: boolean().notNull().default(false),
  enableLive: boolean().notNull().default(false),
});
