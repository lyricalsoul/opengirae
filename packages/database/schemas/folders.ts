import { check, index, integer, pgEnum, pgTable, text, timestamp, unique, uniqueIndex } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { cards } from "./cards";
import { discotecaEntries } from "./discoteca";
import { users } from "./users";

export const folderKind = pgEnum("folder_kind", ["cards", "discoteca"]);

// a player's /pasta
export const folders = pgTable("folders", {
  id: integer().primaryKey().generatedAlwaysAsIdentity(),
  userId: integer().notNull().references(() => users.id),
  name: text().notNull(),
  kind: folderKind().notNull().default("cards"),
  text: text().notNull().default(""),
  // the picture's two colors, or its own when there are none
  darkColor: text(),
  lightColor: text(),
  createdAt: timestamp().notNull().defaultNow(),
}, (t) => [
  uniqueIndex("folders_name_idx").on(t.userId, sql`lower(immutable_unaccent(${t.name}))`),
  check("folders_both_colors", sql`num_nonnulls(${t.darkColor}, ${t.lightColor}) <> 1`),
]);

export const folderItems = pgTable("folder_items", {
  id: integer().primaryKey().generatedAlwaysAsIdentity(),
  folderId: integer().notNull().references(() => folders.id, { onDelete: "cascade" }),
  cardId: integer().references(() => cards.id, { onDelete: "cascade" }),
  entryId: integer().references(() => discotecaEntries.id, { onDelete: "cascade" }),
  position: integer().notNull(),
}, (t) => [
  unique("folder_items_unique").on(t.folderId, t.cardId, t.entryId).nullsNotDistinct(),
  index("folder_items_card_idx").on(t.cardId).where(sql`${t.cardId} IS NOT NULL`),
  index("folder_items_entry_idx").on(t.entryId).where(sql`${t.entryId} IS NOT NULL`),
  check("folder_items_one_item", sql`num_nonnulls(${t.cardId}, ${t.entryId}) = 1`),
]);
