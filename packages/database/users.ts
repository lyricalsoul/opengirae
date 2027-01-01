import { toLocale, type Locale } from '@girae/i18n';
import { users, userProfiles, linkedAccounts, pastConnections } from "./schemas/users";
import type { PageStyle } from "./pageStyle";
import { userCards, wishlist, cardDrawHistory, trades } from "./schemas/cards";
import { userDiscoteca } from "./schemas/discoteca";
import { boughtItems, storeItems } from "./schemas/vanities";
import { ascensions } from "./schemas/prestige";
import { folders } from "./schemas/folders";
import { notifications } from "./schemas/notifications";
import { auditLogs } from "./schemas/audit";
import { EconomyDB } from "./economy";
import { economy } from "./schemas/economy";
import { MAX_CONNECTED_ACCOUNTS, PHOTO } from "./constants";
import { maybeTransaction } from "./decorators";
import { db } from "./index";
import { closeForMerge } from "./tradeCleanup";
import { isBlocked, mergeBlocks } from "./blocks";
import type { ChatFrom } from "./chatRules";
import { renameClashingFolders } from "./folders";
import { HANDLE_DAYS, similarHandles } from "./handleRules";
import { isUniqueViolation } from "./errors";
import { webAccounts } from "./schemas/webAccounts";
import type { DrizzleClient } from "./decorators";
import { eq, sql, and, or, gte, ilike, desc, inArray, isNull, ne, gt } from "drizzle-orm";

// 'web' is an account made on the site, see webAccounts.ts. there is no bot there, so nothing can be sent to it
export type Platform = 'telegram' | 'discord' | 'web' | 'none';

type NewUser = { platform: Platform; platformId: string; displayName: string; avatarUrl: string; language?: string };

type UserSortField = 'displayName' | 'coins' | 'usedDraws' | 'isBanned' | 'isAdmin';

// Full pre-merge snapshot of the account /link is about to dissolve - stored as an audit_logs
// row (action 'users.merge') so UsersDB.undoLastMergeForUser can rebuild it later. Everything
// here mirrors a side effect mergeUsers actually performs; if mergeUsers starts touching a new
// table, the snapshot (and the undo logic below) needs the matching new field.
type MergeSnapshot = {
  mainUserId: number
  secondaryUserId: number
  secondaryUser: Omit<typeof users.$inferSelect, 'coins'> & { coins: number }
  secondaryProfile: typeof userProfiles.$inferSelect | null
  dissolvedMarriages: Array<{ side: 'main' | 'secondary'; partnerUserId: number }>
  userCards: Array<{ cardId: number; count: number; tradable: boolean }>
  wishlist: Array<{ cardId: number; position: number }>
  boughtItems: Array<{ itemId: number; boughtAt: Date }>
  cardDrawHistoryIds: number[]
  auditLogIds: number[]
  tradesAsUser1Ids: number[]
  tradesAsUser2Ids: number[]
  linkedAccounts: Array<{ id: number; platform: string; platformId: string }>
  // these are missing in merges from before the new year's update
  folders?: Array<{ id: number; name: string }>
  connections?: { theirs: number[]; newToMain: number[] }
  notificationIds?: number[]
  // these are missing in merges from before 2027
  discoteca?: Array<{ entryId: number; count: number; tradable: boolean }>
  // everything in MERGE_KEYED_TABLES and MERGE_PLAIN_REFS. `mainHad`: main had the same one, so theirs was dropped
  keyed?: Array<{ table: string; row: Record<string, unknown>; mainHad: boolean }>
  refs?: Array<{ table: string; column: string; ids: number[] }>
  // the ones from before designs were store items have ownsEdgy and no itemIds
  mainBefore?: { ascendedAt: Date | null; ownsEdgy?: boolean; itemIds?: number[] }
}

export type ConnectResult = 'ok' | 'already' | 'elsewhere' | 'full'

export type UndoMergeResult =
  | { ok: false; reason: 'no_pending_merge' | 'already_reverted' }
  | {
    ok: true
    newSecondaryUserId: number
    movedLinkedAccounts: Array<{ platform: string; platformId: string }>
    coinsReturned: number
    coinsShortfall: number
    reputationReturned: number
    reputationShortfall: number
    cardShortfalls: Array<{ cardId: number; requested: number; returned: number }>
    entryShortfalls: Array<{ entryId: number; requested: number; returned: number }>
    restoredMarriages: number
    failedMarriages: number
  }


// every FK into users that mergeUsers handles via the generic loop below (the older tables are handled inline in mergeUsers). A new table referencing users must be added here or inline - tests/users/mergeUsersCoverage.test.ts fails otherwise, and an uncovered FK makes the final DELETE FROM users abort every /link for that account.
// keyed: unique on (userId, ...keys), so the secondary's row is dropped when main already has the same key. plain: no uniqueness, just repointed.
export const MERGE_KEYED_TABLES: ReadonlyArray<{ table: string; keys: readonly string[] }> = [
  { table: 'subcategory_goals', keys: ['subcategoryId'] },
  { table: 'subcategory_completion_rewards', keys: ['subcategoryId'] },
  { table: 'promo_code_redemptions', keys: ['promoCodeId'] },
  { table: 'storefront_purchases', keys: ['cardId', 'entryId', 'storefrontId'] },
  { table: 'discoteca_wishlist', keys: ['entryId'] },
  { table: 'discoteca_genre_goals', keys: ['subcategoryId'] },
  { table: 'auction_watches', keys: ['cardId'] },
  { table: 'hipoteca_sessions', keys: [] },
  { table: 'wanted_claims', keys: ['wantedId'] },
  { table: 'ascension_accounts', keys: ['ascensionId'] },
  { table: 'chat_members', keys: ['roomId'] },
];
export const MERGE_PLAIN_REFS: ReadonlyArray<{ table: string; column: string }> = [
  { table: 'auctions', column: 'sellerId' },
  { table: 'auctions', column: 'currentBidderId' },
  { table: 'auction_bids', column: 'bidderId' },
  { table: 'auction_watch_notifications', column: 'userId' },
  { table: 'card_customization_submissions', column: 'userId' },
  { table: 'hipoteca_sessions', column: 'staffId' },
  { table: 'audit_logs', column: 'revertedByAdminId' },
  { table: 'trade_listings', column: 'userId' },
  { table: 'trade_offers', column: 'fromUserId' },
  { table: 'trade_offers', column: 'toUserId' },
  { table: 'folders', column: 'userId' },
  { table: 'notifications', column: 'userId' },
  { table: 'ascensions', column: 'userId' },
  { table: 'ascensions', column: 'refusedBy' },
  { table: 'gift_messages', column: 'fromUserId' },
  { table: 'gift_messages', column: 'toUserId' },
  { table: 'reports', column: 'reporterId' },
  { table: 'reports', column: 'reportedId' },
  { table: 'report_decisions', column: 'userId' },
  { table: 'chat_rooms', column: 'startedById' },
  { table: 'chat_messages', column: 'userId' },
];
// the snapshot has its own lists for these
const RESTORED_APART = ['folders', 'notifications'];
const sameKeys = (keys: readonly string[]) => sql.join(keys.map(k => sql` AND m.${sql.identifier(k)} IS NOT DISTINCT FROM s.${sql.identifier(k)}`), sql``);

// written out: in a query on one table drizzle leaves the table's name out, and the id would be the block's
const isVisible = (viewerId: number) => and(ne(users.id, viewerId), eq(users.isBanned, false), eq(users.privacyMode, false), sql`NOT ${isBlocked(viewerId, sql.raw('users.id'))}`);

export class UsersDB {
  static listUsers = maybeTransaction('listUsers', async (client, opts: {
    limit?: number; offset?: number; query?: string; sortField?: UserSortField; sortDir?: 'asc' | 'desc';
  } = {}) => {
    const { limit = 50, offset = 0, query, sortField, sortDir } = opts;
    const where = query ? ilike(users.displayName, `%${query}%`) : undefined;

    const sortColumns = {
      displayName: users.displayName,
      coins: users.coins,
      usedDraws: users.usedDraws,
      isBanned: users.isBanned,
      isAdmin: users.isAdmin,
    };
    // no explicit sort: keep the original newest-first default
    const column = sortField ? sortColumns[sortField] : users.id;
    const direction = sortField ? (sortDir ?? 'asc') : 'desc';
    const orderBy = direction === 'desc' ? desc(column) : column;

    const [rows, total] = await Promise.all([
      client.select().from(users).where(where).orderBy(orderBy, users.id).limit(limit).offset(offset),
      client.select({ total: sql<number>`CAST(COUNT(*) AS INTEGER)` }).from(users).where(where).then(r => r[0]?.total ?? 0),
    ]);

    return { rows, total };
  })

  static setBanned = maybeTransaction('setBanned', (client, userId: number, isBanned: boolean, banMessage?: string) =>
    UsersDB.setBannedWithClient(client, userId, isBanned, banMessage))

  static async setBannedWithClient(client: DrizzleClient, userId: number, isBanned: boolean, banMessage?: string) {
    return await client
      .update(users)
      .set({ isBanned, banMessage: isBanned ? (banMessage ?? null) : null, bannedAt: isBanned ? sql`CASE WHEN ${users.isBanned} THEN ${users.bannedAt} ELSE now() END` : null })
      .where(eq(users.id, userId))
      .returning()
      .then(rows => rows[0]);
  }

  static setReceiveMessages = maybeTransaction('setReceiveMessages', async (client, userId: number, receiveMessages: boolean) => {
    await client.update(users).set({ receiveMessages }).where(eq(users.id, userId));
  })

  static setAdult = maybeTransaction('setAdult', async (client, userId: number) => {
    await client.update(users).set({ isAdult: true }).where(eq(users.id, userId));
  })

  static setChatFrom = maybeTransaction('setChatFrom', async (client, userId: number, chatFrom: ChatFrom) => {
    await client.update(users).set({ chatFrom }).where(eq(users.id, userId));
  })

  static setIsAdmin = maybeTransaction('setIsAdmin', async (client, userId: number, isAdmin: boolean) => {
    return await client
      .update(users)
      .set({ isAdmin })
      .where(eq(users.id, userId))
      .returning()
      .then(rows => rows[0]);
  })

  static setPrivacyMode = maybeTransaction('setPrivacyMode', async (client, userId: number, privacyMode: boolean) => {
    return await client
      .update(users)
      .set({ privacyMode })
      .where(eq(users.id, userId))
      .returning()
      .then(rows => rows[0]);
  })

  static getUserById = maybeTransaction('getUserById', async (client, id: number) => {
    return await client.select().from(users).where(eq(users.id, id)).limit(1).then(a => a?.[0]);
  })

  static getUsersByIds = maybeTransaction('getUsersByIds', async (client, ids: number[]) => {
    if (ids.length === 0) return [];
    return await client.select().from(users).where(inArray(users.id, ids));
  })

  static isViewable(viewerId: number, target: { id: number; privacyMode: boolean }): boolean {
    return target.id === viewerId || !target.privacyMode
  }

  static getUserByPlatformAccount = maybeTransaction('getUserByPlatformAccount', async (client, platform: Platform, platformId: string) => {
    return await client
      .select({ users: users })
      .from(linkedAccounts)
      .innerJoin(users, eq(linkedAccounts.userId, users.id))
      .where(and(eq(linkedAccounts.platform, platform), eq(linkedAccounts.platformId, platformId)))
      .limit(1)
      .then(rows => rows[0]?.users);
  })

  // getUserByPlatformAccount as a plain read: the mini app and every button click ask, and nothing is decided in the same transaction
  static async findAccount(platform: Platform, platformId: string) {
    const [row] = await db
      .select({ user: users })
      .from(linkedAccounts)
      .innerJoin(users, eq(linkedAccounts.userId, users.id))
      .where(and(eq(linkedAccounts.platform, platform), eq(linkedAccounts.platformId, platformId)))
      .limit(1);
    return row?.user;
  }

  // the language this person reads: their /idioma choice, or what their app reports
  static getLocale = maybeTransaction('getLocale', async (client, platform: Platform, platformId: string): Promise<Locale> => {
    const [row] = await client
      .select({ language: sql<string | null>`coalesce(${users.language}, ${linkedAccounts.language})` })
      .from(linkedAccounts)
      .innerJoin(users, eq(linkedAccounts.userId, users.id))
      .where(and(eq(linkedAccounts.platform, platform), eq(linkedAccounts.platformId, platformId)))
      .limit(1);
    return toLocale(row?.language);
  })

  static setLanguage = maybeTransaction('setLanguage', async (client, userId: number, language: Locale) => {
    await client.update(users).set({ language }).where(eq(users.id, userId));
  })

  // Resolves a user's id on a specific platform - the inverse of getUserByPlatformAccount.
  static getPlatformIdForUser = maybeTransaction('getPlatformIdForUser', async (client, userId: number, platform: Platform): Promise<string | undefined> => {
    return await client
      .select({ platformId: linkedAccounts.platformId })
      .from(linkedAccounts)
      .where(and(eq(linkedAccounts.userId, userId), eq(linkedAccounts.platform, platform)))
      .limit(1)
      .then(rows => rows[0]?.platformId);
  })

  // everywhere this player can sign in from
  static getPlatforms = maybeTransaction('getPlatforms', async (client, userId: number): Promise<Platform[]> => {
    const rows = await client.selectDistinct({ platform: linkedAccounts.platform }).from(linkedAccounts).where(eq(linkedAccounts.userId, userId)).orderBy(linkedAccounts.platform);
    return rows.map(r => r.platform as Platform);
  })

  // Batched getPlatformIdForUser, for building mention() links without one query per user.
  static getPlatformIdsForUsers = maybeTransaction('getPlatformIdsForUsers', async (client, userIds: number[], platform: Platform): Promise<Map<number, string>> => {
    if (userIds.length === 0) return new Map();
    const rows = await client
      .select({ userId: linkedAccounts.userId, platformId: linkedAccounts.platformId })
      .from(linkedAccounts)
      .where(and(inArray(linkedAccounts.userId, userIds), eq(linkedAccounts.platform, platform)));
    return new Map(rows.map(r => [r.userId, r.platformId]));
  })

  static getUserByUsername = maybeTransaction('getUserByUsername', async (client, username: string) => {
    return await client
      .select()
      .from(users)
      .where(eq(sql`lower(${users.username})`, username.toLowerCase()))
      .limit(1)
      .then(rows => rows[0]);
  })

  static touchUsername = maybeTransaction('touchUsername', async (client, platform: Platform, platformId: string, username: string | undefined, displayName?: string, avatarUrl?: string, language?: string) => {
    const set: Partial<typeof users.$inferInsert> = {};
    const changed = [];
    if (username) { set.username = username; changed.push(sql`${users.username} IS DISTINCT FROM ${username}`); }
    if (displayName) { set.displayName = displayName; changed.push(sql`${users.displayName} IS DISTINCT FROM ${displayName}`); }
    if (avatarUrl) {
      const next = sql`CASE WHEN ${users.ownPhoto} THEN ${users.avatarUrl} ELSE ${avatarUrl} END`;
      set.avatarUrl = next as never;
      changed.push(sql`${users.avatarUrl} IS DISTINCT FROM ${next}`);
    }
    if (changed.length === 0 && !language) return;

    const [link] = await client
      .select({ id: linkedAccounts.id, userId: linkedAccounts.userId, language: linkedAccounts.language })
      .from(linkedAccounts)
      .where(and(eq(linkedAccounts.platform, platform), eq(linkedAccounts.platformId, platformId)))
      .limit(1);
    if (!link) return;

    if (language && language !== link.language) {
      await client.update(linkedAccounts).set({ language }).where(eq(linkedAccounts.id, link.id));
    }
    if (changed.length === 0) return;

    await client
      .update(users)
      .set(set)
      .where(and(eq(users.id, link.userId), or(...changed)));
  })

  static addCoins = maybeTransaction('addCoins', async (client, userId: number, amount: number) => {
    return await client
      .update(users)
      .set({ coins: sql`${users.coins} + ${amount}` })
      .where(eq(users.id, userId))
      .returning()
      .then(rows => rows[0]);
  })

  // unlike spendCoins, doesn't touch the treasury or treasuryContributed - this is a confiscation, not a purchase.
  static removeCoins = maybeTransaction('removeCoins', async (client, userId: number, amount: number): Promise<boolean> => {
    // a negative amount would pass the gte check and mint coins
    if (!Number.isInteger(amount) || amount <= 0) return false;
    const [updated] = await client
      .update(users)
      .set({ coins: sql`${users.coins} - ${amount}` })
      .where(and(eq(users.id, userId), gte(users.coins, amount)))
      .returning();
    return !!updated;
  })

  static spendCoins = maybeTransaction('spendCoins', async (client, userId: number, amount: number): Promise<boolean> => {
    return await EconomyDB.deductCoinsToTreasury(client, userId, amount);
  })

  // player-to-player transfer (e.g. /pix) - unlike spendCoins, doesn't touch the treasury since nothing is being bought
  static transferCoins = maybeTransaction('transferCoins', async (client, fromUserId: number, toUserId: number, amount: number): Promise<boolean> => {
    if (!Number.isInteger(amount) || amount <= 0) return false;
    const [spendRow] = await client
      .update(users)
      .set({ coins: sql`${users.coins} - ${amount}` })
      .where(and(eq(users.id, fromUserId), gte(users.coins, amount), sql`NOT ${isBlocked(fromUserId, toUserId)}`))
      .returning();
    if (!spendRow) return false;

    const [credited] = await client.update(users).set({ coins: sql`${users.coins} + ${amount}` }).where(eq(users.id, toUserId)).returning({ id: users.id });
    // the debit above is only safe to commit if somebody actually got the coins - throwing rolls it back
    if (!credited) throw new Error(`transferCoins: recipient ${toUserId} does not exist`);
    return true;
  })

  static setFavoriteCard = maybeTransaction('setFavoriteCard', async (client, userId: number, cardId: number) => {
    return await client
      .update(users)
      .set({ favoriteCardId: cardId })
      .where(eq(users.id, userId))
      .returning()
      .then(rows => rows[0]);
  })

  // one guarded UPDATE pays everything, so concurrent /daily calls can't both collect. false = already collected today.
  static claimDaily = maybeTransaction('claimDaily', async (client, userId: number, reward: { streak: number; coins: number; extraDraws: number }): Promise<boolean> => {
    const claimed = await client
      .update(users)
      .set({
        hasGottenDaily: true,
        dailyStreak: reward.streak,
        coins: sql`${users.coins} + ${reward.coins}`,
        maxDraws: sql`${users.maxDraws} + ${reward.extraDraws}`,
      })
      .where(and(eq(users.id, userId), eq(users.hasGottenDaily, false)))
      .returning({ id: users.id });
    return claimed.length > 0;
  })

  static setSupportChannelJoined = maybeTransaction('setSupportChannelJoined', async (client, userId: number, joined: boolean) => {
    await client
      .update(users)
      .set({ hasJoinedSupportChannel: joined, supportChannelCheckedAt: new Date() })
      .where(eq(users.id, userId));
  })

  static resetMidnightStats = maybeTransaction('resetMidnightStats', async (client) => {
    await client
      .update(users)
      .set({ dailyStreak: 0 })
      .where(and(eq(users.hasGottenDaily, false), ne(users.dailyStreak, 0)));

    await client
      .update(users)
      .set({ hasGottenDaily: false, hasGivenRepToday: false, giroPackagesBoughtToday: 0 })
      .where(or(eq(users.hasGottenDaily, true), eq(users.hasGivenRepToday, true), ne(users.giroPackagesBoughtToday, 0)));
  })

  // false = the giver already gave their point today, or one of the two blocked the other
  static giveReputation = maybeTransaction('giveReputation', async (client, giverId: number, targetId: number): Promise<boolean> => {
    const claimed = await client
      .update(users)
      .set({ hasGivenRepToday: true })
      .where(and(eq(users.id, giverId), eq(users.hasGivenRepToday, false), sql`NOT ${isBlocked(giverId, targetId)}`))
      .returning({ id: users.id });
    if (claimed.length === 0) return false;

    await client
      .update(userProfiles)
      .set({ reputation: sql`${userProfiles.reputation} + 1` })
      .where(eq(userProfiles.userId, targetId));
    return true;
  })

  static getUserProfileByPlatformAccount = maybeTransaction('getUserProfileByPlatformAccount', async (client, platform: Platform, platformId: string) => {
    return await client
      .select()
      .from(userProfiles)
      .innerJoin(users, eq(userProfiles.userId, users.id))
      .innerJoin(linkedAccounts, eq(linkedAccounts.userId, users.id))
      .where(and(eq(linkedAccounts.platform, platform), eq(linkedAccounts.platformId, platformId)))
      .limit(1)
      .then(a => a?.[0])
  })

  static getEquippedItemIds(profile?: { equipedBackgroundId: number | null; equipedStickerId: number | null; equipedProfileId: number | null }): { background: number | null; sticker: number | null; profile: number | null } {
    return {
      background: profile?.equipedBackgroundId ?? null,
      sticker: profile?.equipedStickerId ?? null,
      profile: profile?.equipedProfileId ?? null,
    };
  }

  static ensureUser = maybeTransaction('ensureUser', (client, data: NewUser) => UsersDB.ensureUserWithClient(client, data));

  static async ensureUserWithClient(client: DrizzleClient, data: NewUser) {
    const [existingLink] = await client
      .select({ userId: linkedAccounts.userId })
      .from(linkedAccounts)
      .where(and(eq(linkedAccounts.platform, data.platform), eq(linkedAccounts.platformId, data.platformId)))
      .limit(1);

    if (existingLink) {
      return await client.select().from(users).where(eq(users.id, existingLink.userId)).limit(1).then(rows => rows[0] ?? null);
    }

    const [user] = await client
      .insert(users)
      .values({ displayName: data.displayName, avatarUrl: data.avatarUrl })
      .returning();
    if (!user) return null;

    await client.insert(userProfiles).values({ userId: user.id }).onConflictDoNothing();

    const [link] = await client
      .insert(linkedAccounts)
      .values({ userId: user.id, platform: data.platform, platformId: data.platformId, language: data.language })
      .onConflictDoNothing()
      .returning();

    if (link) return user;

    // lost a race to another concurrent insert - clean up our orphan and return the winner.
    await client.delete(userProfiles).where(eq(userProfiles.userId, user.id));
    await client.delete(users).where(eq(users.id, user.id));

    return await client
      .select({ users: users })
      .from(linkedAccounts)
      .innerJoin(users, eq(linkedAccounts.userId, users.id))
      .where(and(eq(linkedAccounts.platform, data.platform), eq(linkedAccounts.platformId, data.platformId)))
      .limit(1)
      .then(rows => rows[0]?.users ?? null);
  }

  static updateAvatar = maybeTransaction('updateAvatar', async (client, userId: number, avatarUrl: string) => {
    return await client
      .update(users)
      .set({ avatarUrl, avatarUpdatedAt: new Date() })
      .where(and(eq(users.id, userId), eq(users.ownPhoto, false)))
      .returning()
      .then(rows => rows[0]);
  })

  // counted before anything is stored, so many at once can't get past the limit
  static claimPhotoChange = maybeTransaction('claimPhotoChange', async (client, userId: number): Promise<boolean> => {
    await client.select({ id: users.id }).from(users).where(eq(users.id, userId)).for('update');
    const today = await client.$count(auditLogs, and(eq(auditLogs.action, 'users.photo'), eq(auditLogs.actorUserId, userId), sql`${auditLogs.createdAt} > now() - interval '1 day'`));
    if (today >= PHOTO.perDay) return false;
    await client.insert(auditLogs).values({ actorUserId: userId, action: 'users.photo', metadata: {} });
    return true;
  })

  // null: back to none, and telegram or discord bring theirs. gives the uploaded one it replaces, whose file has to go
  static setPhoto = maybeTransaction('setPhoto', async (client, userId: number, url: string | null): Promise<string | null> => {
    const [old] = await client.select({ url: users.avatarUrl, ownPhoto: users.ownPhoto }).from(users).where(eq(users.id, userId)).for('update');
    if (!old || (url === null && !old.ownPhoto)) return null;
    await client.update(users).set({ avatarUrl: url ?? '', ownPhoto: url !== null }).where(eq(users.id, userId));
    return old.ownPhoto ? old.url : null;
  })

  static updateUserProfile = maybeTransaction('updateUserProfile', async (client, userId: number, data: Partial<typeof userProfiles.$inferInsert>) => {
    return await client
      .update(userProfiles)
      .set(data)
      .where(eq(userProfiles.userId, userId))
      .returning()
      .then(rows => rows[0]);
  })

  // an @ is taken by a player or kept for a web account that waits, so no index covers both. whoever gives one away calls this first
  static lockHandle = (client: DrizzleClient, handle: string) => client.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${`handle:${handle}`}, 0))`)

  static async takenHandlesWithClient(client: DrizzleClient, handles: string[]): Promise<Set<string>> {
    const used = await client.select({ handle: users.handle }).from(users).where(inArray(users.handle, handles));
    const kept = await client.select({ handle: webAccounts.handle }).from(webAccounts).where(inArray(webAccounts.handle, handles));
    return new Set([...used, ...kept].map(r => r.handle!));
  }

  // while someone types. undefined: it's free. a list: it's taken, and these aren't
  static suggestHandles = maybeTransaction('suggestHandles', async (client, handle: string): Promise<string[] | undefined> => {
    const similar = similarHandles(handle);
    const taken = await UsersDB.takenHandlesWithClient(client, [handle, ...similar]);
    return taken.has(handle) ? similar.filter(h => !taken.has(h)).slice(0, 3) : undefined;
  })

  // the rules about names are in handleRules.ts, and whoever calls checks them
  static setHandle = async (userId: number, handle: string): Promise<{ ok: true } | { ok: false; reason: 'taken' } | { ok: false; reason: 'too_soon'; until: Date }> => {
    try {
      const done = await db.transaction(async tx => {
        await UsersDB.lockHandle(tx, handle);
        const [kept] = await tx.select({ id: webAccounts.id }).from(webAccounts).where(eq(webAccounts.handle, handle));
        if (kept) return { ok: false, reason: 'taken' } as const;
        const [changed] = await tx.update(users)
          .set({ handle, handleChangedAt: sql`now()` })
          .where(and(eq(users.id, userId), sql`${users.handle} IS DISTINCT FROM ${handle}`,
            or(isNull(users.handleChangedAt), sql`${users.handleChangedAt} < now() - make_interval(days => ${HANDLE_DAYS})`)))
          .returning({ id: users.id });
        return changed && { ok: true } as const;
      });
      if (done) return done;
    } catch (e) {
      if (isUniqueViolation(e)) return { ok: false, reason: 'taken' };
      throw e;
    }
    const mine = await UsersDB.getUserById(userId);
    return mine?.handle === handle ? { ok: true } : { ok: false, reason: 'too_soon', until: new Date((mine?.handleChangedAt ?? new Date()).getTime() + HANDLE_DAYS * 24 * 60 * 60 * 1000) };
  }

  // undefined too when nobody else may see it
  static getByHandle = maybeTransaction('getByHandle', async (client, handle: string) =>
    client.select({ user: users, profile: userProfiles }).from(users).innerJoin(userProfiles, eq(userProfiles.userId, users.id))
      .where(and(eq(users.handle, handle), eq(users.isBanned, false), eq(users.privacyMode, false))).then(r => r[0]))

  // someone else's page, for a player. undefined is the same for private, banned and blocked
  static getVisible = maybeTransaction('getVisiblePlayer', async (client, viewerId: number, id: number) =>
    client.select({ user: users, profile: userProfiles }).from(users).innerJoin(userProfiles, eq(userProfiles.userId, users.id)).where(and(eq(users.id, id), isVisible(viewerId))).then(r => r[0]))

  // which of these have a page this player can open
  static getVisibleAmong = maybeTransaction('getVisibleAmong', async (client, viewerId: number, ids: number[]): Promise<number[]> =>
    ids.length ? (await client.select({ id: users.id }).from(users).where(and(inArray(users.id, ids), isVisible(viewerId)))).map(r => r.id) : [])

  // only what is in `change`, in one write, so two tabs don't undo each other
  static updatePageStyle = maybeTransaction('updatePageStyle', async (client, userId: number, change: PageStyle) => {
    await client
      .update(userProfiles)
      .set({ pageStyle: sql`coalesce(${userProfiles.pageStyle}, '{}'::jsonb) || ${JSON.stringify(change)}::jsonb` })
      .where(eq(userProfiles.userId, userId));
  })

  // false = no draws left.
  static consumeDraw = maybeTransaction('consumeDraw', (client, userId: number) => UsersDB.tryConsumeDrawAsPenaltyWithClient(client, userId))

  // drawRateLevel adds one each. returns who just got every draw back and asked to be told.
  static decrementUsedDraws = maybeTransaction('decrementUsedDraws', (client, amount: number) => UsersDB.decrementUsedDrawsWithClient(client, amount))

  static async decrementUsedDrawsWithClient(client: DrizzleClient, amount: number): Promise<number[]> {
    const rows = await client
      .update(users)
      .set({ usedDraws: sql`GREATEST(${users.usedDraws} - ${amount} - ${users.drawRateLevel}, 0)` })
      .where(gt(users.usedDraws, 0))
      .returning({ id: users.id, usedDraws: users.usedDraws, notify: users.notifyDrawsFull, isBanned: users.isBanned });
    return rows.filter(u => u.usedDraws === 0 && u.notify && !u.isBanned).map(u => u.id);
  }

  // the accounts that pool draws with this one, itself included.
  private static async connectedWithClient(client: DrizzleClient, userId: number) {
    const me = client.select({ connectionId: users.connectionId }).from(users).where(eq(users.id, userId));
    const rows = await client
      .select({ id: users.id, displayName: users.displayName, isBanned: users.isBanned, connectionId: users.connectionId, usedDraws: users.usedDraws, maxDraws: users.maxDraws })
      .from(users)
      .where(or(eq(users.id, userId), eq(users.connectionId, me)))
      .orderBy(users.id)
      .for('update');
    // a banned account keeps its draws
    return rows.map(({ usedDraws, maxDraws, ...u }) => ({ ...u, drawsLeft: u.isBanned ? 0 : Math.max(0, maxDraws - usedDraws) }));
  }

  static getConnectedAccounts = maybeTransaction('getConnectedAccounts', (client, userId: number) => UsersDB.connectedWithClient(client, userId))

  private static async checkConnection(client: DrizzleClient, userId: number, otherId: number) {
    const mine = await UsersDB.connectedWithClient(client, userId);
    const theirs = await UsersDB.connectedWithClient(client, otherId);
    const result: ConnectResult = mine.some(u => u.id === otherId) ? 'already'
      : mine.length > 1 && theirs.length > 1 ? 'elsewhere'
        : mine.length + theirs.length > MAX_CONNECTED_ACCOUNTS ? 'full' : 'ok';
    return { result, group: mine.length > 1 ? mine : theirs };
  }

  static canConnectAccounts = maybeTransaction('canConnectAccounts', async (client, userId: number, otherId: number) =>
    (await UsersDB.checkConnection(client, userId, otherId)).result)

  static connectAccounts = maybeTransaction('connectAccounts', async (client, userId: number, otherId: number): Promise<ConnectResult> => {
    // one at a time for everybody: two requests accepted together could pass the limit. it is rare enough not to matter
    await client.execute(sql`SELECT pg_advisory_xact_lock(hashtext('connectAccounts'))`);
    const { result, group } = await UsersDB.checkConnection(client, userId, otherId);
    if (result === 'ok') {
      const connectionId = group.length > 1 ? group[0]!.connectionId : crypto.randomUUID();
      await client.update(users).set({ connectionId }).where(inArray(users.id, [userId, otherId]));
    }
    return result;
  })

  // false = they aren't connected. Removing yourself is leaving.
  static disconnectAccount = maybeTransaction('disconnectAccount', async (client, userId: number, removedId: number): Promise<boolean> => {
    const group = await UsersDB.connectedWithClient(client, userId);
    if (group.length < 2 || !group.some(u => u.id === removedId)) return false;
    await client.update(users).set({ connectionId: null }).where(eq(users.id, removedId));
    await UsersDB.rememberConnections(client, removedId, group.map(u => u.id));
    return true;
  })

  private static async rememberConnections(client: DrizzleClient, userId: number, otherIds: number[]) {
    const others = otherIds.filter(id => id !== userId);
    if (others.length === 0) return;
    await client.insert(pastConnections)
      .values(others.flatMap(id => [{ userId, pastUserId: id }, { userId: id, pastUserId: userId }]))
      .onConflictDoNothing();
  }

  // the accounts this one was connected to and left, or that left it. one of them may be connected again.
  static getPastConnections = maybeTransaction('getPastConnections', async (client, userId: number): Promise<number[]> => {
    const rows = await client.select({ id: pastConnections.pastUserId }).from(pastConnections)
      .where(eq(pastConnections.userId, userId)).orderBy(pastConnections.pastUserId);
    return rows.map(r => r.id);
  })

  static collectDraws = maybeTransaction('collectDraws', async (client, userId: number): Promise<{ collected: number; from: number; left: number }> => {
    const group = await UsersDB.connectedWithClient(client, userId);
    const sources = group.filter(u => u.id !== userId && u.drawsLeft > 0);
    const collected = sources.reduce((sum, u) => sum + u.drawsLeft, 0);
    if (collected > 0) {
      await client.update(users).set({ usedDraws: users.maxDraws }).where(inArray(users.id, sources.map(u => u.id)));
      await client.update(users).set({ usedDraws: sql`${users.usedDraws} - ${collected}` }).where(eq(users.id, userId));
    }
    return { collected, from: sources.length, left: collected + (group.find(u => u.id === userId)?.drawsLeft ?? 0) };
  })

  static setNotifyDrawsFull = maybeTransaction('setNotifyDrawsFull', async (client, userId: number, notifyDrawsFull: boolean) => {
    await client.update(users).set({ notifyDrawsFull }).where(eq(users.id, userId));
  })

  static setNotifyWishInStore = maybeTransaction('setNotifyWishInStore', async (client, userId: number, notifyWishInStore: boolean) => {
    await client.update(users).set({ notifyWishInStore }).where(eq(users.id, userId));
  })

  // single guarded UPDATE claims the tier slot, spends coins, and grants draws atomically -
  // zero rows updated covers insufficient funds, a stale/already-claimed tier, and exhaustion
  // all at once; the caller re-reads the row afterward to report which one it was.
  static buyGiroPackage = maybeTransaction('buyGiroPackage', async (
    client, userId: number, expectedTierIndex: number, price: number, giros: number
  ): Promise<{ ok: true } | { ok: false }> => {
    const [updated] = await client
      .update(users)
      .set({
        coins: sql`${users.coins} - ${price}`,
        giroPackagesBoughtToday: sql`${users.giroPackagesBoughtToday} + 1`,
        usedDraws: sql`${users.usedDraws} - ${giros}`,
        treasuryContributed: sql`${users.treasuryContributed} + ${price}`,
      })
      .where(and(
        eq(users.id, userId),
        gte(users.coins, price),
        eq(users.giroPackagesBoughtToday, expectedTierIndex),
      ))
      .returning();
    if (!updated) return { ok: false };

    await client.update(economy).set({ treasuryBalance: sql`${economy.treasuryBalance} + ${price}` });
    return { ok: true };
  })

  // AuditDB.revertDonation's penalty chain, step 2: take one available draw atomically.
  static async tryConsumeDrawAsPenaltyWithClient(client: DrizzleClient, userId: number): Promise<boolean> {
    const [row] = await client
      .update(users)
      .set({ usedDraws: sql`${users.usedDraws} + 1` })
      .where(and(eq(users.id, userId), sql`${users.usedDraws} < ${users.maxDraws}`))
      .returning();
    return !!row;
  }

  static giveTemporaryDraws = maybeTransaction('giveTemporaryDraws', async (client, userId: number, amount: number) => {
    return await client
      .update(users)
      .set({ usedDraws: sql`${users.usedDraws} - ${amount}` })
      .where(eq(users.id, userId))
      .returning()
      .then(rows => rows[0]);
  })

  // clamped at maxDraws so remaining draws (maxDraws - usedDraws) never goes negative.
  static takeTemporaryDraws = maybeTransaction('takeTemporaryDraws', async (client, userId: number, amount: number) => {
    return await client
      .update(users)
      .set({ usedDraws: sql`LEAST(${users.usedDraws} + ${amount}, ${users.maxDraws})` })
      .where(eq(users.id, userId))
      .returning()
      .then(rows => rows[0]);
  })

  static setMakeCardsTradeableByDefault = maybeTransaction('setMakeCardsTradeableByDefault', async (client, userId: number, value: boolean) => {
    return await client
      .update(users)
      .set({ makeCardsTradeableByDefault: value })
      .where(eq(users.id, userId))
      .returning()
      .then(rows => rows[0]);
  })

  static mergeUsers = maybeTransaction('mergeUsers', async (client, mainUserId: number, secondaryUserId: number): Promise<'ok' | 'ascended'> => {
    // snapshot everything mergeUsers is about to touch on the secondary side, BEFORE any
    // mutation - this is what UsersDB.undoLastMergeForUser rebuilds the account from later.
    // locked first (in id order, so two merges can't deadlock): a concurrent spend must not land between this read and the credit below.
    const lockedUsers = await client.select().from(users).where(inArray(users.id, [mainUserId, secondaryUserId])).orderBy(users.id).for('update');
    const secondaryUser = lockedUsers.find(u => u.id === secondaryUserId);
    // a second concurrent merge of the same secondary would otherwise log a snapshot-less 'users.merge' row that /unlink then picks first and chokes on
    if (!secondaryUser) throw new Error(`mergeUsers: secondary user ${secondaryUserId} no longer exists`);
    // prestige gets harder to earn the more an account has, so adding up what several earned would get around that
    const [ascended] = await client.select({ id: ascensions.id }).from(ascensions).where(and(eq(ascensions.userId, secondaryUserId), eq(ascensions.status, 'done'))).limit(1);
    if (ascended || secondaryUser.prestige > 0) return 'ascended';
    const [secondaryProfile] = await client.select().from(userProfiles).where(eq(userProfiles.userId, secondaryUserId)).for('update');
    const [mainProfile] = await client.select().from(userProfiles).where(eq(userProfiles.userId, mainUserId));
    const secondaryCardsSnapshot = await client.select({ cardId: userCards.cardId, count: userCards.count, tradable: userCards.tradable }).from(userCards).where(eq(userCards.userId, secondaryUserId)).for('update');
    const secondaryWishlistSnapshot = await client.select({ cardId: wishlist.cardId, position: wishlist.position }).from(wishlist).where(eq(wishlist.userId, secondaryUserId));
    const secondaryBoughtSnapshot = await client.select({ itemId: boughtItems.itemId, boughtAt: boughtItems.boughtAt }).from(boughtItems).where(eq(boughtItems.userId, secondaryUserId));
    const mainBought = await client.select({ itemId: boughtItems.itemId }).from(boughtItems).where(eq(boughtItems.userId, mainUserId));
    const secondaryDiscoteca = await client.select({ entryId: userDiscoteca.entryId, count: userDiscoteca.count, tradable: userDiscoteca.tradable }).from(userDiscoteca).where(eq(userDiscoteca.userId, secondaryUserId)).for('update');
    const secondaryDrawHistoryIds = (await client.select({ id: cardDrawHistory.id }).from(cardDrawHistory).where(eq(cardDrawHistory.userId, secondaryUserId))).map(r => r.id);
    const secondaryAuditLogIds = (await client.select({ id: auditLogs.id }).from(auditLogs).where(eq(auditLogs.actorUserId, secondaryUserId))).map(r => r.id);
    const tradesAsUser1Ids = (await client.select({ id: trades.id }).from(trades).where(eq(trades.user1Id, secondaryUserId))).map(r => r.id);
    const tradesAsUser2Ids = (await client.select({ id: trades.id }).from(trades).where(eq(trades.user2Id, secondaryUserId))).map(r => r.id);
    const secondaryLinkedAccounts = await client.select({ id: linkedAccounts.id, platform: linkedAccounts.platform, platformId: linkedAccounts.platformId }).from(linkedAccounts).where(eq(linkedAccounts.userId, secondaryUserId));

    // dissolve marriages on both sides to avoid a dangling partnerId once secondary is deleted.
    const dissolvedMarriages: MergeSnapshot['dissolvedMarriages'] = [];
    for (const [side, profile] of [['main', mainProfile], ['secondary', secondaryProfile]] as const) {
      if (profile?.isMarried && profile.partnerId) {
        dissolvedMarriages.push({ side, partnerUserId: profile.partnerId });
        await client.update(userProfiles).set({ isMarried: false, partnerId: null }).where(eq(userProfiles.userId, profile.partnerId));
      }
    }
    await client.update(userProfiles).set({ isMarried: false, partnerId: null }).where(eq(userProfiles.userId, mainUserId));
    await client.update(userProfiles).set({ isMarried: false, partnerId: null }).where(eq(userProfiles.userId, secondaryUserId));

    await client.update(linkedAccounts).set({ userId: mainUserId }).where(eq(linkedAccounts.userId, secondaryUserId));

    const main = lockedUsers.find(u => u.id === mainUserId)!;
    await client.update(users).set({
      coins: main.coins + secondaryUser.coins,
      // the later one, or linking a fresh account would skip the wait
      ascendedAt: [main.ascendedAt, secondaryUser.ascendedAt].filter(d => d !== null).sort((a, b) => b.getTime() - a.getTime())[0] ?? null,
      mutedUntil: [main.mutedUntil, secondaryUser.mutedUntil].filter(d => d !== null).sort((a, b) => b.getTime() - a.getTime())[0] ?? null,
    }).where(eq(users.id, mainUserId));
    // what was agreed was about two accounts
    await client.update(ascensions).set({ status: 'changed' }).where(and(eq(ascensions.status, 'waiting'),
      sql`EXISTS (SELECT 1 FROM ascension_accounts a WHERE a."ascensionId" = ${ascensions.id} AND a."userId" IN (${mainUserId}, ${secondaryUserId}))`));
    await client.update(userProfiles).set({ reputation: sql`${userProfiles.reputation} + ${secondaryProfile?.reputation ?? 0}` }).where(eq(userProfiles.userId, mainUserId));

    // sql.identifier() avoids hand-typed column names, which INSERT/ON CONFLICT require unqualified.
    await client.execute(sql`
      INSERT INTO user_cards AS m ("userId", "cardId", count, tradable, "customEmoji", "customMediaUrl", "customMediaType", "updatedAt")
      SELECT ${mainUserId}, "cardId", count, tradable, "customEmoji", "customMediaUrl", "customMediaType", now() FROM user_cards WHERE "userId" = ${secondaryUserId}
      ON CONFLICT ("userId", "cardId") DO UPDATE SET count = m.count + excluded.count,
        "customEmoji" = COALESCE(m."customEmoji", excluded."customEmoji"),
        "customMediaUrl" = COALESCE(m."customMediaUrl", excluded."customMediaUrl"),
        "customMediaType" = CASE WHEN m."customMediaUrl" IS NULL THEN excluded."customMediaType" ELSE m."customMediaType" END
    `);
    await client.delete(userCards).where(eq(userCards.userId, secondaryUserId));

    await client.execute(sql`
      INSERT INTO ${wishlist} (${sql.identifier(wishlist.userId.name)}, ${sql.identifier(wishlist.cardId.name)}, ${sql.identifier(wishlist.position.name)}, ${sql.identifier(wishlist.createdAt.name)})
      SELECT ${mainUserId}, ${wishlist.cardId}, ${wishlist.position}, ${wishlist.createdAt} FROM ${wishlist} WHERE ${wishlist.userId} = ${secondaryUserId}
      ON CONFLICT (${sql.identifier(wishlist.userId.name)}, ${sql.identifier(wishlist.cardId.name)}) DO NOTHING
    `);
    await client.delete(wishlist).where(eq(wishlist.userId, secondaryUserId));

    await client.execute(sql`
      INSERT INTO ${boughtItems} (${sql.identifier(boughtItems.userId.name)}, ${sql.identifier(boughtItems.itemId.name)}, ${sql.identifier(boughtItems.boughtAt.name)})
      SELECT ${mainUserId}, ${boughtItems.itemId}, ${boughtItems.boughtAt} FROM ${boughtItems} WHERE ${boughtItems.userId} = ${secondaryUserId}
      ON CONFLICT (${sql.identifier(boughtItems.userId.name)}, ${sql.identifier(boughtItems.itemId.name)}) DO NOTHING
    `);
    await client.delete(boughtItems).where(eq(boughtItems.userId, secondaryUserId));

    await client.update(cardDrawHistory).set({ userId: mainUserId }).where(eq(cardDrawHistory.userId, secondaryUserId));
    await client.update(auditLogs).set({ actorUserId: mainUserId }).where(eq(auditLogs.actorUserId, secondaryUserId));
    await client.update(trades).set({ user1Id: mainUserId }).where(eq(trades.user1Id, secondaryUserId));
    await client.update(trades).set({ user2Id: mainUserId }).where(eq(trades.user2Id, secondaryUserId));

    // user_discoteca is a counted pile like user_cards: sum into main's row, move the rest.
    await client.execute(sql`
      UPDATE user_discoteca m SET count = m.count + s.count, "updatedAt" = now(),
        "customEmoji" = COALESCE(m."customEmoji", s."customEmoji"),
        "customMediaUrl" = COALESCE(m."customMediaUrl", s."customMediaUrl"),
        "customMediaType" = CASE WHEN m."customMediaUrl" IS NULL THEN s."customMediaType" ELSE m."customMediaType" END
      FROM user_discoteca s WHERE s."userId" = ${secondaryUserId} AND m."userId" = ${mainUserId} AND m."entryId" = s."entryId"
    `);
    await client.execute(sql`
      UPDATE user_discoteca s SET "userId" = ${mainUserId}
      WHERE s."userId" = ${secondaryUserId} AND NOT EXISTS (SELECT 1 FROM user_discoteca m WHERE m."userId" = ${mainUserId} AND m."entryId" = s."entryId")
    `);
    await client.execute(sql`DELETE FROM user_discoteca WHERE "userId" = ${secondaryUserId}`);

    await closeForMerge(client, mainUserId, secondaryUserId);
    await mergeBlocks(client, mainUserId, secondaryUserId);
    const secondaryFolders = await client.select({ id: folders.id, name: folders.name }).from(folders).where(eq(folders.userId, secondaryUserId));
    await renameClashingFolders(client, mainUserId, secondaryUserId);
    const secondaryNotifications = await client.select({ id: notifications.id }).from(notifications).where(eq(notifications.userId, secondaryUserId));

    const keyed: NonNullable<MergeSnapshot['keyed']> = [];
    const refs: NonNullable<MergeSnapshot['refs']> = [];
    for (const { table, keys } of MERGE_KEYED_TABLES) {
      const t = sql.identifier(table);
      const sameKey = sameKeys(keys);
      const { rows } = await client.execute<{ row: Record<string, unknown>; mainHad: boolean }>(sql`
        SELECT to_jsonb(s) AS row, EXISTS (SELECT 1 FROM ${t} m WHERE m."userId" = ${mainUserId}${sameKey}) AS "mainHad" FROM ${t} s WHERE s."userId" = ${secondaryUserId}`);
      keyed.push(...rows.map(r => ({ table, ...r })));
      await client.execute(sql`
        UPDATE ${t} s SET "userId" = ${mainUserId}
        WHERE s."userId" = ${secondaryUserId} AND NOT EXISTS (SELECT 1 FROM ${t} m WHERE m."userId" = ${mainUserId}${sameKey})
      `);
      await client.execute(sql`DELETE FROM ${t} WHERE "userId" = ${secondaryUserId}`);
    }
    for (const { table, column } of MERGE_PLAIN_REFS) {
      if (table === 'card_customization_submissions') {
        // at most one pending submission per (user, card) or (user, entry): drop the secondary's pending duplicate instead of violating that index
        await client.execute(sql`
          DELETE FROM card_customization_submissions s WHERE s."userId" = ${secondaryUserId} AND s.status = 'pending'
            AND EXISTS (SELECT 1 FROM card_customization_submissions m WHERE m."userId" = ${mainUserId} AND m.status = 'pending' AND (m."cardId" = s."cardId" OR m."entryId" = s."entryId"))
        `);
      }
      const { rows } = await client.execute<{ id: number }>(sql`UPDATE ${sql.identifier(table)} SET ${sql.identifier(column)} = ${mainUserId} WHERE ${sql.identifier(column)} = ${secondaryUserId} RETURNING id`);
      if (rows.length && !RESTORED_APART.includes(table)) refs.push({ table, column, ids: rows.map(r => r.id) });
    }

    // main now has what came from those accounts. the secondary's own rows go away with it
    const connected = secondaryUser.connectionId
      ? await client.select({ id: users.id }).from(users).where(and(eq(users.connectionId, secondaryUser.connectionId), ne(users.id, secondaryUserId)))
      : [];
    const past = await client.select({ id: pastConnections.pastUserId }).from(pastConnections).where(eq(pastConnections.userId, secondaryUserId));
    const theirs = [...new Set([...past, ...connected].map(u => u.id))];
    const ofMain = (await client.select({ id: pastConnections.pastUserId }).from(pastConnections).where(eq(pastConnections.userId, mainUserId))).map(u => u.id);
    await UsersDB.rememberConnections(client, mainUserId, theirs);

    // main's singular fields already win by construction - just delete what's left of secondary.
    await client.delete(userProfiles).where(eq(userProfiles.userId, secondaryUserId));
    await client.delete(users).where(eq(users.id, secondaryUserId));
    if (!main.handle && secondaryUser.handle) await client.update(users).set({ handle: secondaryUser.handle, handleChangedAt: secondaryUser.handleChangedAt }).where(eq(users.id, mainUserId));

    const snapshot: MergeSnapshot = {
      mainUserId, secondaryUserId,
      secondaryUser,
      secondaryProfile: secondaryProfile ?? null,
      dissolvedMarriages,
      userCards: secondaryCardsSnapshot,
      wishlist: secondaryWishlistSnapshot,
      boughtItems: secondaryBoughtSnapshot,
      cardDrawHistoryIds: secondaryDrawHistoryIds,
      auditLogIds: secondaryAuditLogIds,
      tradesAsUser1Ids, tradesAsUser2Ids,
      linkedAccounts: secondaryLinkedAccounts,
      folders: secondaryFolders,
      notificationIds: secondaryNotifications.map(n => n.id),
      discoteca: secondaryDiscoteca, keyed, refs,
      connections: { theirs, newToMain: theirs.filter(id => id !== mainUserId && !ofMain.includes(id)) },
      mainBefore: { ascendedAt: main.ascendedAt, itemIds: mainBought.map(b => b.itemId) },
    };
    await client.insert(auditLogs).values({ actorUserId: mainUserId, action: 'users.merge', metadata: snapshot });
    return 'ok';
  })

  // /unlink: finds the most recent not-yet-undone /link for this (now-merged) account and
  // reverses it. Claim-lock on the audit_logs row (revertedAt IS NULL) makes this safe even if
  // two staff race - see AuditDB.revertDonation for the same pattern. Coins/reputation/card
  // counts are only reversible up to whatever main *currently* has (main may have spent some of
  // what came in from the merge since) - this clamps to what's available and reports the
  // shortfall rather than going negative or refusing outright. See docs/agent/03-commands.md.
  static undoLastMergeForUser = maybeTransaction('undoLastMergeForUser', async (client, mainUserId: number, adminUserId: number): Promise<UndoMergeResult> => {
    const [pending] = await client
      .select({ id: auditLogs.id })
      .from(auditLogs)
      .where(and(
        eq(auditLogs.action, 'users.merge'),
        sql`(${auditLogs.metadata}->>'mainUserId')::int = ${mainUserId}`,
        isNull(auditLogs.revertedAt),
      ))
      .orderBy(desc(auditLogs.createdAt))
      .limit(1);
    if (!pending) return { ok: false, reason: 'no_pending_merge' };

    const [claimed] = await client
      .update(auditLogs)
      .set({ revertedAt: sql`now()`, revertedByAdminId: adminUserId })
      .where(and(eq(auditLogs.id, pending.id), eq(auditLogs.action, 'users.merge'), isNull(auditLogs.revertedAt)))
      .returning();
    if (!claimed) return { ok: false, reason: 'already_reverted' };

    const snap = claimed.metadata as MergeSnapshot;
    const { mainUserId: snapMainId, secondaryUserId, secondaryUser, secondaryProfile } = snap;

    const { id: _oldId, createdAt, updatedAt: _updatedAt, avatarUpdatedAt, supportChannelCheckedAt, ascendedAt, bannedAt, mutedUntil, coins: secondaryCoins, handle: _handle, handleChangedAt: _handleChangedAt, ...secondaryUserRest } = secondaryUser;

    // FOR UPDATE: the clamp below reads main's balance and then subtracts it, so main can't spend in between
    const [mainUserRow] = await client.select({ coins: users.coins, ascendedAt: users.ascendedAt }).from(users).where(eq(users.id, snapMainId)).for('update');
    const coinsReturned = Math.min(secondaryCoins, mainUserRow?.coins ?? 0);
    const coinsShortfall = secondaryCoins - coinsReturned;

    // its old id is free, since ids are never given twice. a local database with its counter set back is the exception
    const [taken] = await client.select({ id: users.id }).from(users).where(eq(users.id, secondaryUserId));
    const [newSecondary] = await client.insert(users).overridingSystemValue().values({
      ...(taken ? {} : { id: secondaryUserId }),
      ...secondaryUserRest,
      createdAt: new Date(createdAt),
      avatarUpdatedAt: avatarUpdatedAt ? new Date(avatarUpdatedAt) : null,
      supportChannelCheckedAt: supportChannelCheckedAt ? new Date(supportChannelCheckedAt) : null,
      ascendedAt: ascendedAt ? new Date(ascendedAt) : null,
      bannedAt: bannedAt ? new Date(bannedAt) : null,
      mutedUntil: mutedUntil ? new Date(mutedUntil) : null,
      coins: coinsReturned,
      boostedSubcategoryId: null, // it may be gone, and picking it again is free
      connectionId: null, // its old group may be full by now
      // the @ stays with main or with whoever has it by now, and this one can pick another
    }).returning();
    const newSecondaryId = newSecondary!.id;
    await client.update(users).set({ coins: sql`${users.coins} - ${coinsReturned}` }).where(eq(users.id, snapMainId));

    let reputationReturned = 0;
    let reputationShortfall = 0;
    if (secondaryProfile) {
      const { id: _profId, userId: _profUserId, createdAt: profCreatedAt, updatedAt: _profUpdatedAt, isMarried: _im, partnerId: _pid, reputation: secondaryReputation, ...profileRest } = secondaryProfile;
      const [mainProfileRow] = await client.select({ reputation: userProfiles.reputation }).from(userProfiles).where(eq(userProfiles.userId, snapMainId)).for('update');
      reputationReturned = Math.min(secondaryReputation, mainProfileRow?.reputation ?? 0);
      reputationShortfall = secondaryReputation - reputationReturned;

      await client.insert(userProfiles).values({
        ...profileRest,
        userId: newSecondaryId,
        createdAt: new Date(profCreatedAt),
        reputation: reputationReturned,
        isMarried: false,
        partnerId: null,
      });
      await client.update(userProfiles).set({ reputation: sql`${userProfiles.reputation} - ${reputationReturned}` }).where(eq(userProfiles.userId, snapMainId));
    } else {
      // every user row is expected to have exactly one profile row (see UsersDB.ensureUser) -
      // the secondary somehow didn't, so give the resurrected account a fresh default one.
      await client.insert(userProfiles).values({ userId: newSecondaryId }).onConflictDoNothing();
    }

    if (snap.mainBefore) {
      // unless main ascended since, the wait it has came from the other account
      if (ascendedAt && mainUserRow?.ascendedAt?.getTime() === new Date(ascendedAt).getTime()) {
        await client.update(users).set({ ascendedAt: snap.mainBefore.ascendedAt && new Date(snap.mainBefore.ascendedAt) }).where(eq(users.id, snapMainId));
      }
    }
    for (const { id, name } of snap.folders ?? []) {
      await client.update(folders).set({ userId: newSecondaryId, name }).where(and(eq(folders.id, id), eq(folders.userId, snapMainId)));
    }
    if (snap.notificationIds?.length) {
      await client.update(notifications).set({ userId: newSecondaryId }).where(and(inArray(notifications.id, snap.notificationIds), eq(notifications.userId, snapMainId)));
    }
    if (snap.connections) {
      const { theirs, newToMain } = snap.connections;
      if (newToMain.length) await client.delete(pastConnections).where(or(
        and(eq(pastConnections.userId, snapMainId), inArray(pastConnections.pastUserId, newToMain)),
        and(eq(pastConnections.pastUserId, snapMainId), inArray(pastConnections.userId, newToMain))));
      const stillHere = theirs.length ? await client.select({ id: users.id }).from(users).where(inArray(users.id, theirs)) : [];
      await UsersDB.rememberConnections(client, newSecondaryId, stillHere.map(u => u.id));
    }

    // marriages: dedupe by unordered pair first (a mutual main<->secondary marriage produces two
    // snapshot entries pointing at each other) and resolve against LIVE state, not state this
    // same loop is mutating, or the second entry of a mutual pair would see itself as "already
    // remarried" from the first entry's own update.
    const pairKey = (a: number, b: number) => [a, b].sort((x, y) => x - y).join('-');
    const pairs = new Map<string, { a: number; b: number }>();
    for (const m of snap.dissolvedMarriages) {
      const restoreToUserId = m.side === 'main' ? snapMainId : newSecondaryId;
      const partnerUserId = m.partnerUserId === secondaryUserId ? newSecondaryId : m.partnerUserId;
      pairs.set(pairKey(restoreToUserId, partnerUserId), { a: restoreToUserId, b: partnerUserId });
    }
    let restoredMarriages = 0;
    let failedMarriages = 0;
    for (const { a, b } of pairs.values()) {
      const [profA] = await client.select({ isMarried: userProfiles.isMarried }).from(userProfiles).where(eq(userProfiles.userId, a));
      const [profB] = await client.select({ isMarried: userProfiles.isMarried }).from(userProfiles).where(eq(userProfiles.userId, b));
      if (profA && !profA.isMarried && profB && !profB.isMarried) {
        await client.update(userProfiles).set({ isMarried: true, partnerId: b }).where(eq(userProfiles.userId, a));
        await client.update(userProfiles).set({ isMarried: true, partnerId: a }).where(eq(userProfiles.userId, b));
        restoredMarriages++;
      } else {
        failedMarriages++;
      }
    }

    const cardShortfalls: Array<{ cardId: number; requested: number; returned: number }> = [];
    for (const c of snap.userCards) {
      const [row] = await client.select({ count: userCards.count }).from(userCards).where(and(eq(userCards.userId, snapMainId), eq(userCards.cardId, c.cardId))).for('update');
      const available = row?.count ?? 0;
      const returned = Math.min(c.count, available);
      if (returned < c.count) cardShortfalls.push({ cardId: c.cardId, requested: c.count, returned });
      if (returned <= 0) continue;

      await client.insert(userCards).values({ userId: newSecondaryId, cardId: c.cardId, count: returned, tradable: c.tradable });
      const remaining = available - returned;
      if (remaining > 0) await client.update(userCards).set({ count: remaining }).where(and(eq(userCards.userId, snapMainId), eq(userCards.cardId, c.cardId)));
      else await client.delete(userCards).where(and(eq(userCards.userId, snapMainId), eq(userCards.cardId, c.cardId)));
    }

    const entryShortfalls: Array<{ entryId: number; requested: number; returned: number }> = [];
    for (const d of snap.discoteca ?? []) {
      const mine = and(eq(userDiscoteca.userId, snapMainId), eq(userDiscoteca.entryId, d.entryId));
      const [row] = await client.select({ count: userDiscoteca.count }).from(userDiscoteca).where(mine).for('update');
      const available = row?.count ?? 0;
      const returned = Math.min(d.count, available);
      if (returned < d.count) entryShortfalls.push({ entryId: d.entryId, requested: d.count, returned });
      if (returned <= 0) continue;
      await client.insert(userDiscoteca).values({ userId: newSecondaryId, entryId: d.entryId, count: returned, tradable: d.tradable });
      if (available > returned) await client.update(userDiscoteca).set({ count: available - returned }).where(mine);
      else await client.delete(userDiscoteca).where(mine);
    }

    // only while main still has it, as with the wishlist below. what both had is given back as a copy
    for (const { table, row, mainHad: both } of snap.keyed ?? []) {
      const keys = MERGE_KEYED_TABLES.find(k => k.table === table)?.keys;
      if (!keys) continue;
      const t = sql.identifier(table);
      const theirs = sql`jsonb_populate_record(NULL::${t}, ${JSON.stringify({ ...row, userId: newSecondaryId })}::jsonb) s`;
      await client.execute(both
        ? sql`INSERT INTO ${t} OVERRIDING SYSTEM VALUE SELECT s.* FROM ${theirs} WHERE EXISTS (SELECT 1 FROM ${t} m WHERE m."userId" = ${snapMainId}${sameKeys(keys)}) ON CONFLICT DO NOTHING`
        : sql`UPDATE ${t} m SET "userId" = ${newSecondaryId} FROM ${theirs} WHERE m."userId" = ${snapMainId}${sameKeys(keys)}`);
    }
    for (const { table, column, ids } of snap.refs ?? []) {
      if (!MERGE_PLAIN_REFS.some(r => r.table === table && r.column === column)) continue;
      const c = sql.identifier(column);
      await client.execute(sql`UPDATE ${sql.identifier(table)} SET ${c} = ${newSecondaryId} WHERE ${c} = ${snapMainId} AND id IN (SELECT jsonb_array_elements_text(${JSON.stringify(ids)}::jsonb)::int)`);
    }

    // wishlist/boughtItems have no fungible amount - only move an entry back if main still has
    // it (if main already removed it, or re-added the same card/item independently since the
    // merge, there's nothing distinguishable left to hand back).
    for (const w of snap.wishlist) {
      const [row] = await client.select().from(wishlist).where(and(eq(wishlist.userId, snapMainId), eq(wishlist.cardId, w.cardId)));
      if (!row) continue;
      await client.delete(wishlist).where(and(eq(wishlist.userId, snapMainId), eq(wishlist.cardId, w.cardId)));
      await client.insert(wishlist).values({ userId: newSecondaryId, cardId: w.cardId, position: w.position }).onConflictDoNothing();
    }
    const bought = [...snap.boughtItems];
    const mainHad = [...(snap.mainBefore?.itemIds ?? [])];
    const [edgy] = snap.mainBefore && !snap.mainBefore.itemIds && secondaryProfile?.ownsEdgy
      ? await client.select({ id: storeItems.id }).from(storeItems).where(eq(storeItems.theme, 'flip3d_profile'))
      : [];
    if (edgy) {
      bought.push({ itemId: edgy.id, boughtAt: new Date() });
      if (snap.mainBefore?.ownsEdgy) mainHad.push(edgy.id);
    }
    for (const b of bought) {
      const [row] = await client.select().from(boughtItems).where(and(eq(boughtItems.userId, snapMainId), eq(boughtItems.itemId, b.itemId)));
      if (!row) continue;
      if (!mainHad.includes(b.itemId)) {
        await client.delete(boughtItems).where(and(eq(boughtItems.userId, snapMainId), eq(boughtItems.itemId, b.itemId)));
        await client.update(userProfiles).set({
          equipedProfileId: sql`nullif(${userProfiles.equipedProfileId}, ${b.itemId})`,
          equipedBackgroundId: sql`nullif(${userProfiles.equipedBackgroundId}, ${b.itemId})`,
          equipedStickerId: sql`nullif(${userProfiles.equipedStickerId}, ${b.itemId})`,
        }).where(eq(userProfiles.userId, snapMainId));
      }
      await client.insert(boughtItems).values({ userId: newSecondaryId, itemId: b.itemId, boughtAt: new Date(b.boughtAt) }).onConflictDoNothing();
    }

    if (edgy && secondaryProfile?.profileTheme) await client.update(userProfiles).set({ equipedProfileId: edgy.id }).where(eq(userProfiles.userId, newSecondaryId));

    // history/log/trade rows are row-id based, not amount-based - repoint exactly what was
    // captured, only if still attributed to main (never touch rows main generated on its own).
    if (snap.cardDrawHistoryIds.length) await client.update(cardDrawHistory).set({ userId: newSecondaryId }).where(and(inArray(cardDrawHistory.id, snap.cardDrawHistoryIds), eq(cardDrawHistory.userId, snapMainId)));
    if (snap.auditLogIds.length) await client.update(auditLogs).set({ actorUserId: newSecondaryId }).where(and(inArray(auditLogs.id, snap.auditLogIds), eq(auditLogs.actorUserId, snapMainId)));
    if (snap.tradesAsUser1Ids.length) await client.update(trades).set({ user1Id: newSecondaryId }).where(and(inArray(trades.id, snap.tradesAsUser1Ids), eq(trades.user1Id, snapMainId)));
    if (snap.tradesAsUser2Ids.length) await client.update(trades).set({ user2Id: newSecondaryId }).where(and(inArray(trades.id, snap.tradesAsUser2Ids), eq(trades.user2Id, snapMainId)));

    const linkedAccountIds = snap.linkedAccounts.map(a => a.id);
    let movedLinkedAccounts: MergeSnapshot['linkedAccounts'] = [];
    if (linkedAccountIds.length) {
      movedLinkedAccounts = await client
        .update(linkedAccounts)
        .set({ userId: newSecondaryId })
        .where(and(inArray(linkedAccounts.id, linkedAccountIds), eq(linkedAccounts.userId, snapMainId)))
        .returning({ id: linkedAccounts.id, platform: linkedAccounts.platform, platformId: linkedAccounts.platformId });
    }

    await client.insert(auditLogs).values({
      actorUserId: adminUserId,
      action: 'users.unlink',
      metadata: { mergeLogId: claimed.id, mainUserId: snapMainId, newSecondaryUserId: newSecondaryId },
    });

    return {
      ok: true,
      newSecondaryUserId: newSecondaryId,
      movedLinkedAccounts: movedLinkedAccounts.map(a => ({ platform: a.platform, platformId: a.platformId })),
      coinsReturned, coinsShortfall,
      reputationReturned, reputationShortfall,
      cardShortfalls, entryShortfalls,
      restoredMarriages, failedMarriages,
    };
  })

  // the accounts that became part of this one with /link and still are
  static async getMergedAccounts(userId: number): Promise<Array<{ id: number; displayName: string; at: Date }>> {
    return await db.select({
      id: sql<number>`(${auditLogs.metadata}->>'secondaryUserId')::int`,
      displayName: sql<string>`${auditLogs.metadata}->'secondaryUser'->>'displayName'`,
      at: auditLogs.createdAt,
    }).from(auditLogs)
      .where(and(eq(auditLogs.action, 'users.merge'), eq(auditLogs.actorUserId, userId), isNull(auditLogs.revertedAt)))
      .orderBy(auditLogs.createdAt);
  }

  // Last resort for a /link from before mergeUsers snapshotted: no data to split fairly, so every OTHER linked account gets spun off empty and the named one keeps everything (not a mint).
  static unlinkAllExcept = maybeTransaction('unlinkAllExcept', async (
    client, keepPlatform: Platform, keepPlatformId: string,
  ): Promise<
    | { ok: false; reason: 'not_found' }
    | { ok: true; mainUserId: number; separatedAccounts: Array<{ platform: string; platformId: string; newUserId: number }> }
  > => {
    const mainUserId = await client
      .select({ userId: linkedAccounts.userId })
      .from(linkedAccounts)
      .where(and(eq(linkedAccounts.platform, keepPlatform), eq(linkedAccounts.platformId, keepPlatformId)))
      .limit(1)
      .then(rows => rows[0]?.userId);
    if (!mainUserId) return { ok: false, reason: 'not_found' };

    const allLinks = await client
      .select({ platform: linkedAccounts.platform, platformId: linkedAccounts.platformId })
      .from(linkedAccounts)
      .where(eq(linkedAccounts.userId, mainUserId));
    const others = allLinks.filter(l => !(l.platform === keepPlatform && l.platformId === keepPlatformId));

    const separatedAccounts: Array<{ platform: string; platformId: string; newUserId: number }> = [];
    for (const other of others) {
      const [newUser] = await client.insert(users).values({ displayName: 'Conta separada via /unlink', avatarUrl: '' }).returning();
      if (!newUser) continue;
      await client.insert(userProfiles).values({ userId: newUser.id }).onConflictDoNothing();
      await client.update(linkedAccounts).set({ userId: newUser.id }).where(and(eq(linkedAccounts.platform, other.platform), eq(linkedAccounts.platformId, other.platformId)));
      separatedAccounts.push({ platform: other.platform, platformId: other.platformId, newUserId: newUser.id });
    }

    return { ok: true, mainUserId, separatedAccounts };
  })

}
