import {
  integer,
  pgTable,
  text,
  boolean,
  timestamp,
  unique,
  uuid,
  index,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { cards } from "./cards";
import { storeItems } from "./vanities";
import { discotecaEntries } from "./discoteca";
import { STARTING_DRAWS } from "../constants";

export const users = pgTable("users", {
  id: integer().primaryKey().generatedAlwaysAsIdentity(),
  username: text(),
  isBanned: boolean().notNull().default(false),
  banMessage: text(),
  obscureMode: boolean().notNull().default(false),
  isAdmin: boolean().notNull().default(false),
  specialUser: boolean().notNull().default(false),

  createdAt: timestamp().notNull().defaultNow(),
  updatedAt: timestamp().notNull().defaultNow(),

  luckModifier: integer().notNull().default(100),
  coins: integer().notNull().default(0),
  privacyMode: boolean().notNull().default(false),
  makeCardsTradeableByDefault: boolean().notNull().default(false),
  notifyDrawsFull: boolean().notNull().default(false),

  language: text(), // picked with /idioma; empty follows linked_accounts.language
  displayName: text().notNull(),
  avatarUrl: text().notNull(),
  avatarUpdatedAt: timestamp(),

  maxDraws: integer().notNull().default(STARTING_DRAWS),
  usedDraws: integer().notNull().default(0),
  connectionId: uuid(), // shared by the accounts connected with /conectar
  giroPackagesBoughtToday: integer().notNull().default(0),
  hasGottenDaily: boolean().notNull().default(false),
  dailyStreak: integer().notNull().default(0),
  hasJoinedSupportChannel: boolean().notNull().default(false),
  supportChannelCheckedAt: timestamp(),
  hasGivenRepToday: boolean().notNull().default(false),
  treasuryContributed: integer().notNull().default(0),
  // TODO: if user loses card, this should be set to NULL. they need the card to make them their favorite.
  favoriteCardId: integer()
    .references(() => cards.id)
}, (t) => [
  index("users_username_lower_idx").on(sql`lower(${t.username})`),
  index("users_connection_idx").on(t.connectionId).where(sql`${t.connectionId} IS NOT NULL`),
]);

export const userProfiles = pgTable("user_profiles", {
  id: integer().primaryKey().generatedAlwaysAsIdentity(),
  userId: integer()
    .notNull()
    .unique()
    .references(() => users.id),

  bio: text().notNull().default("Eu ainda não defini minha bio usando /bio!"),
  reputation: integer().notNull().default(0),
  favoriteColor: text().notNull().default("#FF94DB"),
  favoriteCardColor: text(),
  favoriteDiscotecaAlbumId: integer().references(() => discotecaEntries.id),
  favoriteDiscotecaSingleId: integer().references(() => discotecaEntries.id),
  lastFmUsername: text(),

  isMarried: boolean().notNull().default(false),
  partnerId: integer().references(() => users.id),

  createdAt: timestamp().notNull().defaultNow(),
  updatedAt: timestamp().notNull().defaultNow(),

  hideProfileEmojis: boolean().notNull().default(false),
  replaceStickerWithCover: boolean().notNull().default(false),
  // a design from the generator. null is the default one
  profileTheme: text({ enum: ['flip3d_profile'] }),
  profileBackgroundColor: text(),

  equipedBackgroundId: integer().references(() => storeItems.id, { onDelete: "set null" }),
  equipedStickerId: integer().references(() => storeItems.id, { onDelete: "set null" }),
  equipedProfileId: integer().references(() => storeItems.id, { onDelete: "set null" })
});

export const linkedAccounts = pgTable("linked_accounts", {
  id: integer().primaryKey().generatedAlwaysAsIdentity(),
  userId: integer().notNull().references(() => users.id),
  platform: text().notNull(), // 'telegram' | 'discord'
  platformId: text().notNull(),
  language: text(), // as the platform reports it, like 'pt-br'
  createdAt: timestamp().notNull().defaultNow(),
}, (t) => [
  unique().on(t.platform, t.platformId),
  index("linked_accounts_user_idx").on(t.userId),
]);
