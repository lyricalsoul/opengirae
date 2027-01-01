import {
  integer,
  pgTable,
  text,
  boolean,
  timestamp,
  unique,
  uuid,
  index,
  check,
  primaryKey,
  jsonb,
  type AnyPgColumn,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { cards, subcategories } from "./cards";
import { storeItems } from "./vanities";
import { discotecaEntries } from "./discoteca";
import { CHAT_FROM } from "../chatRules";
import { DEFAULT_BIO, STARTING_DRAWS } from "../constants";
import type { PageStyle } from "../pageStyle";

export const users = pgTable("users", {
  id: integer().primaryKey().generatedAlwaysAsIdentity(),
  username: text(), // telegram's
  // the one they pick here, for girae.io/@name. see handleRules.ts
  handle: text().unique(),
  handleChangedAt: timestamp(),
  isBanned: boolean().notNull().default(false),
  banMessage: text(),
  bannedAt: timestamp({ withTimezone: true }), // empty in bans from before it was saved
  mutedUntil: timestamp({ withTimezone: true }), // can play, but not write to anyone
  receiveMessages: boolean().notNull().default(true),
  chatFrom: text({ enum: CHAT_FROM }).notNull().default("everyone"), // who can start a conversation. with privacyMode it's never everyone
  isAdult: boolean().notNull().default(false), // said so on the site. web accounts said it when they signed up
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
  notifyWishInStore: boolean().notNull().default(false),

  language: text(), // picked with /idioma; empty follows linked_accounts.language
  displayName: text().notNull(),
  avatarUrl: text().notNull(),
  avatarUpdatedAt: timestamp(),
  ownPhoto: boolean().notNull().default(false), // avatarUrl was uploaded on the site, so telegram and discord don't replace it

  maxDraws: integer().notNull().default(STARTING_DRAWS),
  usedDraws: integer().notNull().default(0),
  connectionId: uuid(), // shared by the accounts connected with /conectar
  // see prestigeRules.ts. drawLimitLevel is already added to maxDraws
  prestige: integer().notNull().default(0),
  drawRateLevel: integer().notNull().default(0),
  drawLimitLevel: integer().notNull().default(0),
  legendaryLevel: integer().notNull().default(0),
  rareLevel: integer().notNull().default(0),
  boostLevel: integer().notNull().default(0),
  boostedSubcategoryId: integer().references((): AnyPgColumn => subcategories.id, { onDelete: "set null" }),
  ascendedAt: timestamp(), // the last time it went back to zero, for its own ascension or a connected account's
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
  index("users_boosted_subcategory_idx").on(t.boostedSubcategoryId).where(sql`${t.boostedSubcategoryId} IS NOT NULL`),
  check("users_handle_shape", sql`${t.handle} ~ '^[a-z0-9_]{3,20}$'`),
  check("users_prestige_not_negative", sql`${t.prestige} >= 0`),
  index("users_connection_idx").on(t.connectionId).where(sql`${t.connectionId} IS NOT NULL`),
]);

export const userProfiles = pgTable("user_profiles", {
  id: integer().primaryKey().generatedAlwaysAsIdentity(),
  userId: integer()
    .notNull()
    .unique()
    .references(() => users.id),

  bio: text().notNull().default(DEFAULT_BIO),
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
  // unused since designs are store items, to be dropped with ownsEdgy
  profileTheme: text({ enum: ['flip3d_profile'] }),
  profileBackgroundColor: text(),
  ownsEdgy: boolean().notNull().default(false),

  equipedBackgroundId: integer().references(() => storeItems.id, { onDelete: "set null" }),
  equipedStickerId: integer().references(() => storeItems.id, { onDelete: "set null" }),
  // null is the default design
  equipedProfileId: integer().references(() => storeItems.id, { onDelete: "set null" }),
  // the site's page. what is in it may have been refunded or sold since, so check it when reading
  pageStyle: jsonb().$type<PageStyle>()
});

export const linkedAccounts = pgTable("linked_accounts", {
  id: integer().primaryKey().generatedAlwaysAsIdentity(),
  userId: integer().notNull().references(() => users.id),
  platform: text().notNull(), // 'telegram' | 'discord' | 'web'
  platformId: text().notNull(),
  language: text(), // as the platform reports it, like 'pt-br'
  createdAt: timestamp().notNull().defaultNow(),
}, (t) => [
  unique().on(t.platform, t.platformId),
  index("linked_accounts_user_idx").on(t.userId),
]);

// a website login. it points at the identity and not at users, so /link and /unlink move it along
export const playerSessions = pgTable("player_sessions", {
  tokenHash: text().primaryKey(), // sha-256 of the token, which is never stored
  linkedAccountId: integer().notNull().references(() => linkedAccounts.id, { onDelete: "cascade" }),
  createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  expiresAt: timestamp({ withTimezone: true }).notNull(),
}, (t) => [
  index("player_sessions_linked_account_idx").on(t.linkedAccountId),
  index("player_sessions_expires_idx").on(t.expiresAt),
  check("player_sessions_token_is_hashed", sql`${t.tokenHash} ~ '^[0-9a-f]{64}$'`),
]);

// works both ways: neither can send the other anything. see blocks.ts
export const userBlocks = pgTable("user_blocks", {
  blockerId: integer().notNull().references(() => users.id, { onDelete: "cascade" }),
  blockedId: integer().notNull().references(() => users.id, { onDelete: "cascade" }),
  createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  primaryKey({ columns: [t.blockerId, t.blockedId] }),
  index("user_blocks_blocked_idx").on(t.blockedId),
  check("user_blocks_not_yourself", sql`${t.blockerId} <> ${t.blockedId}`),
]);

// who an account was connected to with /conectar and no longer is. one row for each side
export const pastConnections = pgTable("past_connections", {
  userId: integer().notNull().references(() => users.id, { onDelete: "cascade" }),
  pastUserId: integer().notNull().references(() => users.id, { onDelete: "cascade" }),
  endedAt: timestamp().notNull().defaultNow(),
}, (t) => [
  primaryKey({ columns: [t.userId, t.pastUserId] }),
  index("past_connections_past_user_idx").on(t.pastUserId),
]);
