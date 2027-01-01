import { sql } from "drizzle-orm";
import { boolean, check, index, integer, pgTable, text, timestamp, unique, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { MAX_CHAT_TEXT } from "../chatRules";
import { categories } from "./cards";
import { users } from "./users";

// one for everybody, one for each category, and one for each two players talking
export const chatRooms = pgTable("chat_rooms", {
  id: integer().primaryKey().generatedAlwaysAsIdentity(),
  kind: text({ enum: ["everyone", "category", "private"] }).notNull(),
  categoryId: integer().references(() => categories.id, { onDelete: "cascade" }),
  isClosed: boolean().notNull().default(false), // by the staff. only of a public one
  // only of a private one. `new` has no message yet, and `asked` waits for the other one to accept
  state: text({ enum: ["new", "asked", "open", "declined"] }),
  startedById: integer().references(() => users.id, { onDelete: "cascade" }),
  startedAt: timestamp({ withTimezone: true }), // the first message
  createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  uniqueIndex("chat_rooms_one_for_everyone").on(t.kind).where(sql`${t.kind} = 'everyone'`),
  unique("chat_rooms_one_per_category").on(t.categoryId),
  index("chat_rooms_started_idx").on(t.startedById, t.startedAt),
  check("chat_rooms_shape", sql`(${t.kind} = 'category') = (${t.categoryId} IS NOT NULL) AND (${t.kind} = 'private') = (${t.state} IS NOT NULL) AND (${t.kind} = 'private') = (${t.startedById} IS NOT NULL)`),
]);

// the two players of a private one. after /link joins two accounts that talked to each other only one is left, and nobody sees it
export const chatMembers = pgTable("chat_members", {
  id: integer().primaryKey().generatedAlwaysAsIdentity(),
  roomId: integer().notNull().references(() => chatRooms.id, { onDelete: "cascade" }),
  userId: integer().notNull().references(() => users.id, { onDelete: "cascade" }),
  unread: integer().notNull().default(0),
}, (t) => [
  unique("chat_members_once").on(t.roomId, t.userId),
  index("chat_members_user_idx").on(t.userId),
  index("chat_members_unread_idx").on(t.userId).where(sql`${t.unread} > 0`),
]);

export const chatMessages = pgTable("chat_messages", {
  id: integer().primaryKey().generatedAlwaysAsIdentity(),
  roomId: integer().notNull().references(() => chatRooms.id, { onDelete: "cascade" }),
  userId: integer().notNull().references(() => users.id, { onDelete: "cascade" }),
  text: text().notNull(), // empty when it's only cards
  offers: integer().array().notNull().default(sql`'{}'`), // card ids
  wants: integer().array().notNull().default(sql`'{}'`),
  ref: uuid().notNull(), // made by the page, so sending again after a bad connection isn't a second one
  hiddenAt: timestamp({ withTimezone: true }), // by the staff
  createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  index("chat_messages_room_idx").on(t.roomId, t.id),
  index("chat_messages_user_idx").on(t.userId, t.createdAt),
  index("chat_messages_created_idx").on(t.createdAt),
  index("chat_messages_hidden_idx").on(t.hiddenAt).where(sql`${t.hiddenAt} IS NOT NULL`),
  check("chat_messages_length", sql`char_length(${t.text}) <= ${sql.raw(String(MAX_CHAT_TEXT))} AND (${t.text} <> '' OR cardinality(${t.offers} || ${t.wants}) > 0)`),
]);
