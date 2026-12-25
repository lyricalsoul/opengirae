import { boolean, index, integer, pgEnum, pgTable, primaryKey, timestamp } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { users } from "./users";

// changed: the accounts or what they were worth weren't the same when the last one accepted
export const ascensionStatus = pgEnum("ascension_status", ["waiting", "done", "refused", "cancelled", "expired", "changed"]);

export const ascensions = pgTable("ascensions", {
  id: integer().primaryKey().generatedAlwaysAsIdentity(),
  userId: integer().notNull().references(() => users.id),
  status: ascensionStatus().notNull().default("waiting"),
  // what the player was told they would get, and what they got, or would have if it changed
  promised: integer().notNull(),
  received: integer(),
  refusedBy: integer().references(() => users.id, { onDelete: "set null" }),
  createdAt: timestamp().notNull().defaultNow(),
  expiresAt: timestamp().notNull(),
  // when the player was told how it ended
  notifiedAt: timestamp(),
}, (t) => [
  index("ascensions_user_idx").on(t.userId),
  index("ascensions_open_idx").on(t.id).where(sql`${t.notifiedAt} IS NULL`),
]);

export const ascensionAccounts = pgTable("ascension_accounts", {
  ascensionId: integer().notNull().references(() => ascensions.id, { onDelete: "cascade" }),
  userId: integer().notNull().references(() => users.id),
  // false for one that had nothing to lose. it can't be reset if it does by the end
  asked: boolean().notNull(),
  acceptedAt: timestamp(),
}, (t) => [
  primaryKey({ columns: [t.ascensionId, t.userId] }),
  index("ascension_accounts_user_idx").on(t.userId),
]);
