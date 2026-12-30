import { sql } from "drizzle-orm";
import { check, index, integer, jsonb, pgSchema, pgTable, text, timestamp } from "drizzle-orm/pg-core";
import { linkedAccounts, playerSessions, users } from "./users";

// what the game told a player, for the list on the site. `data` has ids and numbers, never text: each reader sees their own language
export const notifications = pgTable("notifications", {
  id: integer().primaryKey().generatedAlwaysAsIdentity(),
  userId: integer().notNull().references(() => users.id, { onDelete: "cascade" }),
  kind: text().notNull(),
  data: jsonb().notNull(),
  readAt: timestamp({ withTimezone: true }),
  createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  index("notifications_user_idx").on(t.userId, t.id),
  index("notifications_unread_idx").on(t.userId, t.id).where(sql`${t.readAt} IS NULL`),
  index("notifications_created_idx").on(t.createdAt),
]);

// the live service can't read or write any table. it calls the functions of the `live` schema, in the migration that made it
export const live = pgSchema("live");

// both belong to a login, so signing out ends them. a telegram mini app has no session, only the identity it proved
const login = {
  linkedAccountId: integer().notNull().references(() => linkedAccounts.id, { onDelete: "cascade" }),
  sessionHash: text().references(() => playerSessions.tokenHash, { onDelete: "cascade" }),
  expiresAt: timestamp({ withTimezone: true }).notNull(),
};

// what the browser shows once to get in
export const liveTickets = pgTable("live_tickets", {
  tokenHash: text().primaryKey(),
  ...login,
}, (t) => [
  index("live_tickets_account_idx").on(t.linkedAccountId),
  index("live_tickets_session_idx").on(t.sessionHash),
  check("live_tickets_token_is_hashed", sql`${t.tokenHash} ~ '^[0-9a-f]{64}$'`),
]);

// who is behind each connection. the service only has the key
export const liveConnections = pgTable("live_connections", {
  keyHash: text().primaryKey(),
  ...login,
  createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  index("live_connections_account_idx").on(t.linkedAccountId),
  index("live_connections_session_idx").on(t.sessionHash),
  check("live_connections_key_is_hashed", sql`${t.keyHash} ~ '^[0-9a-f]{64}$'`),
]);
