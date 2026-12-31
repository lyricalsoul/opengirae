import { sql } from "drizzle-orm";
import { boolean, check, index, integer, pgEnum, pgTable, primaryKey, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { cards } from "./cards";

export const webAccountStatus = pgEnum("web_account_status", ["pending", "approved", "rejected"]);
// device: a random id in a cookie. browser: what the browser says about itself. network: the IP, or the /64 of an IPv6
export const webSignalKind = pgEnum("web_signal_kind", ["device", "browser", "network"]);

const isHash = (column: unknown) => sql`${column} ~ '^[0-9a-f]{64}$'`;
const at = () => timestamp({ withTimezone: true });

// someone who signed up on the site. the player only exists once staff approves it: linked_accounts then has platform 'web'
// and this id. there is no userId here, so /link and /unlink have nothing to move
export const webAccounts = pgTable("web_accounts", {
  id: uuid().primaryKey().defaultRandom(),
  email: text().notNull(), // always as normalizeEmail leaves it
  emailStem: text().notNull(), // without the numbers, to spot giro01, giro02...
  displayName: text().notNull(),
  handle: text(), // the @ kept for them while they wait. approving moves it to users.handle
  language: text().notNull(),
  device: text().notNull(), // for staff to read, like "Chrome, Windows"
  firstCardId: integer().references(() => cards.id, { onDelete: "set null" }),
  status: webAccountStatus().notNull().default("pending"),
  createdAt: at().notNull().defaultNow(),
  decidedAt: at(),
  decidedBy: text(), // the staff login's email: staff has no users row on the website
  decisionEmailedAt: at(),
  welcomedAt: at(), // the first time they got in after being approved
}, (t) => [
  uniqueIndex("web_accounts_email_idx").on(t.email),
  uniqueIndex("web_accounts_handle_idx").on(t.handle),
  index("web_accounts_status_idx").on(t.status, t.createdAt, t.id),
  index("web_accounts_stem_idx").on(t.emailStem),
  index("web_accounts_unsent_idx").on(t.decidedAt).where(sql`${t.decidedAt} IS NOT NULL AND ${t.decisionEmailedAt} IS NULL`),
  check("web_accounts_email_is_normal", sql`${t.email} = lower(${t.email}) AND length(${t.email}) BETWEEN 6 AND 254`),
  check("web_accounts_handle_is_plain", sql`${t.handle} ~ '^[a-z0-9_]{3,20}$'`),
  check("web_accounts_decided", sql`(${t.status} = 'pending') = (${t.decidedAt} IS NULL)`),
]);

// keyed hashes, made by the website: they can be compared with each other and not read back
export const webAccountSignals = pgTable("web_account_signals", {
  accountId: uuid().notNull().references(() => webAccounts.id, { onDelete: "cascade" }),
  kind: webSignalKind().notNull(),
  hash: text().notNull(),
  seenAt: at().notNull().defaultNow(),
}, (t) => [
  primaryKey({ columns: [t.accountId, t.kind, t.hash] }),
  index("web_account_signals_hash_idx").on(t.kind, t.hash),
  check("web_account_signals_is_hashed", isHash(t.hash)),
]);

// the card a visitor drew before signing up. the browser only has the token
export const webFirstCards = pgTable("web_first_cards", {
  tokenHash: text().primaryKey(),
  cardId: integer().notNull().references(() => cards.id, { onDelete: "cascade" }),
  deviceHash: text().notNull(),
  browserHash: text().notNull(),
  networkHash: text().notNull(),
  // the same card shown to a browser that looks the same on the same network, and not a draw of its own
  isCopy: boolean().notNull().default(false),
  createdAt: at().notNull().defaultNow(),
  expiresAt: at().notNull(),
  usedBy: uuid().references(() => webAccounts.id, { onDelete: "set null" }),
  usedAt: at(),
}, (t) => [
  index("web_first_cards_device_idx").on(t.deviceHash),
  index("web_first_cards_network_idx").on(t.networkHash, t.createdAt),
  index("web_first_cards_expires_idx").on(t.expiresAt),
  check("web_first_cards_token_is_hashed", isHash(t.tokenHash)),
]);

// a code sent by email. it only works in the browser that asked for it, which has the token
export const webLoginCodes = pgTable("web_login_codes", {
  tokenHash: text().primaryKey(),
  email: text().notNull(),
  codeHash: text().notNull(),
  attempts: integer().notNull().default(0),
  networkHash: text().notNull(),
  createdAt: at().notNull().defaultNow(),
  expiresAt: at().notNull(),
  verifiedAt: at(), // from here on it proves the email is theirs, and can create one account
  usedAt: at(),
}, (t) => [
  index("web_login_codes_email_idx").on(t.email, t.createdAt),
  index("web_login_codes_network_idx").on(t.networkHash, t.createdAt),
  index("web_login_codes_created_idx").on(t.createdAt),
  check("web_login_codes_token_is_hashed", isHash(t.tokenHash)),
  check("web_login_codes_code_is_hashed", isHash(t.codeHash)),
]);

// the login of an account that can't play yet. player_sessions needs a player, and this one has none
export const webPendingSessions = pgTable("web_pending_sessions", {
  tokenHash: text().primaryKey(),
  accountId: uuid().notNull().references(() => webAccounts.id, { onDelete: "cascade" }),
  createdAt: at().notNull().defaultNow(),
  expiresAt: at().notNull(),
}, (t) => [
  index("web_pending_sessions_account_idx").on(t.accountId),
  index("web_pending_sessions_expires_idx").on(t.expiresAt),
  check("web_pending_sessions_token_is_hashed", isHash(t.tokenHash)),
]);
