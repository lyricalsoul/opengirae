import { index, integer, pgTable, primaryKey, timestamp } from "drizzle-orm/pg-core";
import { cards } from "./cards";
import { users } from "./users";

export const wantedCards = pgTable("wanted_cards", {
  id: integer().primaryKey().generatedAlwaysAsIdentity(),
  cardId: integer().notNull().references(() => cards.id, { onDelete: "cascade" }),
  reward: integer().notNull(),
  // unique, so a job that runs twice for the same week picks once
  startsAt: timestamp().notNull().unique(),
  endsAt: timestamp().notNull(),
}, (t) => [index("wanted_cards_card_idx").on(t.cardId)]);

export const wantedClaims = pgTable("wanted_claims", {
  wantedId: integer().notNull().references(() => wantedCards.id, { onDelete: "cascade" }),
  userId: integer().notNull().references(() => users.id),
  createdAt: timestamp().notNull().defaultNow(),
}, (t) => [
  // the one hand-in per account
  primaryKey({ columns: [t.wantedId, t.userId] }),
  index("wanted_claims_user_idx").on(t.userId),
]);
