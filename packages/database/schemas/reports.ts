import { sql } from "drizzle-orm";
import { check, index, integer, jsonb, pgTable, text, timestamp, unique } from "drizzle-orm/pg-core";
import { REPORT_REASONS } from "../reportRules";
import { chatMessages } from "./chat";
import { users } from "./users";

// what goes with a message. a pair is a card and how many of it
export type Gift = { coins: number } | { cards: [id: number, count: number][] };

// what a player wrote with a gift
export const giftMessages = pgTable("gift_messages", {
  id: integer().primaryKey().generatedAlwaysAsIdentity(),
  fromUserId: integer().notNull().references(() => users.id, { onDelete: "cascade" }),
  toUserId: integer().notNull().references(() => users.id, { onDelete: "cascade" }),
  text: text().notNull(),
  gift: jsonb().$type<Gift>().notNull(),
  createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  index("gift_messages_from_idx").on(t.fromUserId, t.createdAt),
  index("gift_messages_to_idx").on(t.toUserId),
  index("gift_messages_created_idx").on(t.createdAt),
  check("gift_messages_text_length", sql`char_length(${t.text}) BETWEEN 1 AND 200`),
]);

// one answer from the staff to every report open about a player
export const reportDecisions = pgTable("report_decisions", {
  id: integer().primaryKey().generatedAlwaysAsIdentity(),
  userId: integer().notNull().references(() => users.id, { onDelete: "cascade" }),
  action: text({ enum: ["ignore", "mute", "ban"] }).notNull(),
  days: integer(), // only of a mute
  decidedBy: text().notNull(), // staff sign in to the panel without a player
  createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  index("report_decisions_user_idx").on(t.userId),
]);

export const reports = pgTable("reports", {
  id: integer().primaryKey().generatedAlwaysAsIdentity(),
  reporterId: integer().notNull().references(() => users.id, { onDelete: "cascade" }),
  reportedId: integer().notNull().references(() => users.id, { onDelete: "cascade" }),
  messageId: integer().references(() => giftMessages.id, { onDelete: "set null" }),
  chatMessageId: integer().references(() => chatMessages.id, { onDelete: "set null" }),
  text: text().notNull(), // a copy, since messages are deleted earlier
  reason: text({ enum: REPORT_REASONS }).notNull(),
  decisionId: integer().references(() => reportDecisions.id, { onDelete: "cascade" }), // empty while it's open
  createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  unique("reports_once_per_message").on(t.reporterId, t.messageId),
  unique("reports_once_per_chat_message").on(t.reporterId, t.chatMessageId),
  index("reports_chat_message_idx").on(t.chatMessageId),
  index("reports_reported_idx").on(t.reportedId),
  index("reports_message_idx").on(t.messageId),
  index("reports_decision_idx").on(t.decisionId),
  index("reports_open_idx").on(t.reportedId).where(sql`${t.decisionId} IS NULL`),
]);
