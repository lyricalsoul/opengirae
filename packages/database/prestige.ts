import { and, count, desc, eq, gt, inArray, isNotNull, isNull, lte, ne, or, sql } from "drizzle-orm";
import type { AnyPgColumn } from "drizzle-orm/pg-core";
import { eventCards } from "./eventQueries";
import { CARD_DISCARD_REWARDS } from "./constants";
import { maybeTransaction, type DrizzleClient } from "./decorators";
import { ASCENSION_ANSWER_HOURS, ASCENSION_WAIT_DAYS, prestigeFor, upgradeEffect, upgradePrice, type UpgradeId, type UpgradeLevels } from "./prestigeRules";
import { auctions, cardCustomizationSubmissions, cardSubcategories, categories, cards, hipotecaSessions, rarities, subcategories, subcategoryCompletionRewards, userCards } from "./schemas/cards";
import { discotecaEntries, userDiscoteca } from "./schemas/discoteca";
import { ascensionAccounts, ascensions } from "./schemas/prestige";
import { pastConnections, userProfiles, users } from "./schemas/users";
import { boughtItems, storeItems } from "./schemas/vanities";
import { closeForUsers } from "./tradeCleanup";

const DAY_MS = 24 * 60 * 60 * 1000;

type Pile = { count: number; points: number };
export type AscensionAccount = { id: number; displayName: string; cards: Pile; entries: Pile; collections: Pile; coins: number };
export type AscensionRefusal =
  | { reason: 'poor' }
  | { reason: 'recent'; userId: number; until: Date }
  | { reason: 'auction' | 'hipoteca' | 'busy'; userId: number };
export type AscensionPreview = {
  // whoever is ascending comes first
  accounts: AscensionAccount[];
  points: number;
  prestige: number;
  refusal?: AscensionRefusal;
};
export type Ascension = typeof ascensions.$inferSelect;

export const accountPoints = (a: AscensionAccount) => a.cards.points + a.entries.points + a.collections.points + a.coins;
const LEVEL = { drawRate: 'drawRateLevel', drawLimit: 'drawLimitLevel', legendary: 'legendaryLevel', rare: 'rareLevel', boost: 'boostLevel' } as const satisfies Record<UpgradeId, keyof typeof users.$inferSelect>;
export const upgradeLevels = (user: Record<(typeof LEVEL)[UpgradeId], number>): UpgradeLevels =>
  ({ drawRate: user.drawRateLevel, drawLimit: user.drawLimitLevel, legendary: user.legendaryLevel, rare: user.rareLevel, boost: user.boostLevel });

const open = () => and(eq(ascensions.status, 'waiting'), gt(ascensions.expiresAt, new Date()));

// one at a time for everybody, so two requests or two last answers can't both go through. they are rare
const takeTurns = (client: DrizzleClient) => client.execute(sql`SELECT pg_advisory_xact_lock(hashtext('ascension'))`);

// cards of an event survive the reset, so they are worth nothing
const notOfEvent = (cardId: AnyPgColumn) => sql`${cardId} NOT IN ${eventCards}`;

async function piles(client: DrizzleClient, userIds: number[]) {
  const byRarity = { name: rarities.name, count: sql<number>`sum(count)::int` };
  const [ofCards, ofEntries, done] = [
    await client.select({ userId: userCards.userId, ...byRarity }).from(userCards)
      .innerJoin(cards, eq(cards.id, userCards.cardId)).innerJoin(rarities, eq(rarities.id, cards.rarityId))
      .where(and(inArray(userCards.userId, userIds), notOfEvent(userCards.cardId))).groupBy(userCards.userId, rarities.name),
    await client.select({ userId: userDiscoteca.userId, ...byRarity }).from(userDiscoteca)
      .innerJoin(discotecaEntries, eq(discotecaEntries.id, userDiscoteca.entryId)).innerJoin(rarities, eq(rarities.id, discotecaEntries.rarityId))
      .where(inArray(userDiscoteca.userId, userIds)).groupBy(userDiscoteca.userId, rarities.name),
    // the ones that paid out and are still complete: a set that moved on already counts wherever it is now
    await client.select({ userId: subcategoryCompletionRewards.userId, count: sql<number>`count(*)::int`, points: sql<number>`sum("coinsAwarded")::int` })
      .from(subcategoryCompletionRewards)
      .where(and(inArray(subcategoryCompletionRewards.userId, userIds), sql`NOT EXISTS (
        SELECT 1 FROM card_subcategories cs
        LEFT JOIN user_cards uc ON uc."cardId" = cs."cardId" AND uc."userId" = ${subcategoryCompletionRewards.userId}
        WHERE cs."subcategoryId" = ${subcategoryCompletionRewards.subcategoryId} AND coalesce(uc.count, 0) = 0)`))
      .groupBy(subcategoryCompletionRewards.userId),
  ];
  const pile = (rows: { userId: number; name: string; count: number }[], userId: number): Pile => rows.filter(r => r.userId === userId)
    .reduce((sum, r) => ({ count: sum.count + r.count, points: sum.points + r.count * (CARD_DISCARD_REWARDS[r.name] ?? 0) }), { count: 0, points: 0 });
  return (userId: number) => {
    const { count = 0, points = 0 } = done.find(r => r.userId === userId) ?? {};
    return { cards: pile(ofCards, userId), entries: pile(ofEntries, userId), collections: { count, points } };
  };
}

// it has nothing to lose, so it isn't asked
export const isEmpty = (a: AscensionAccount) => a.cards.count === 0 && a.entries.count === 0 && a.coins === 0;

// ignoring: the request being finished, which would otherwise be in its own way
async function look(client: DrizzleClient, userId: number, ignoring?: number): Promise<AscensionPreview> {
  // everyone connected now or before. a banned account can't answer, so it is left alone and adds nothing
  const rows = await client.select({ id: users.id, displayName: users.displayName, coins: users.coins, ascendedAt: users.ascendedAt }).from(users)
    .where(or(eq(users.id, userId), and(eq(users.isBanned, false), or(
      eq(users.connectionId, client.select({ id: users.connectionId }).from(users).where(eq(users.id, userId))),
      inArray(users.id, client.select({ id: pastConnections.pastUserId }).from(pastConnections).where(eq(pastConnections.userId, userId)))))))
    .orderBy(sql`${users.id} <> ${userId}`, users.id);
  const ids = rows.map(r => r.id);
  const pilesOf = await piles(client, ids);
  const accounts = rows.map(({ id, displayName, coins }) => ({ id, displayName, coins, ...pilesOf(id) }));
  const points = accounts.reduce((sum, a) => sum + accountPoints(a), 0);
  const prestige = prestigeFor(points);

  const first = (found: { userId: number | null }[]) => ids.find(id => found.some(f => f.userId === id));
  const refusal = async (): Promise<AscensionRefusal | undefined> => {
    const recent = rows.find(r => r.ascendedAt && r.ascendedAt.getTime() + ASCENSION_WAIT_DAYS * DAY_MS > Date.now());
    if (recent) return { reason: 'recent', userId: recent.id, until: new Date(recent.ascendedAt!.getTime() + ASCENSION_WAIT_DAYS * DAY_MS) };
    const waiting = first(await client.select({ userId: ascensionAccounts.userId }).from(ascensionAccounts).innerJoin(ascensions, eq(ascensions.id, ascensionAccounts.ascensionId))
      .where(and(open(), inArray(ascensionAccounts.userId, ids), ignoring === undefined ? undefined : ne(ascensions.id, ignoring))));
    if (waiting) return { reason: 'busy', userId: waiting };
    // the card or the coins in it would come back after the reset
    const active = await client.select({ sellerId: auctions.sellerId, bidderId: auctions.currentBidderId }).from(auctions)
      .where(and(eq(auctions.status, 'active'), or(inArray(auctions.sellerId, ids), inArray(auctions.currentBidderId, ids))));
    const inAuction = first(active.flatMap(a => [{ userId: a.sellerId }, { userId: a.bidderId }]));
    if (inAuction) return { reason: 'auction', userId: inAuction };
    const held = first(await client.select({ userId: hipotecaSessions.userId }).from(hipotecaSessions).where(inArray(hipotecaSessions.userId, ids)));
    if (held) return { reason: 'hipoteca', userId: held };
    if (prestige < 1) return { reason: 'poor' };
  };
  return { accounts, points, prestige, refusal: await refusal() };
}

async function reset(client: DrizzleClient, ids: number[]) {
  await client.delete(userCards).where(and(inArray(userCards.userId, ids), notOfEvent(userCards.cardId)));
  await client.delete(userDiscoteca).where(inArray(userDiscoteca.userId, ids));
  await client.delete(subcategoryCompletionRewards).where(inArray(subcategoryCompletionRewards.userId, ids));
  await client.delete(cardCustomizationSubmissions).where(and(inArray(cardCustomizationSubmissions.userId, ids), eq(cardCustomizationSubmissions.status, 'pending'),
    or(isNull(cardCustomizationSubmissions.cardId), notOfEvent(cardCustomizationSubmissions.cardId))));
  await closeForUsers(client, ids);
  // without a price it can't be refunded, or coins spent just before would come back
  await client.update(boughtItems).set({ pricePaid: null }).where(and(inArray(boughtItems.userId, ids), isNotNull(boughtItems.pricePaid)));
  await client.update(users).set({ coins: 0, ascendedAt: new Date() }).where(inArray(users.id, ids));
}

async function finish(client: DrizzleClient, { id, userId, promised }: Ascension): Promise<Ascension> {
  const members = await client.select().from(ascensionAccounts).where(eq(ascensionAccounts.ascensionId, id)).orderBy(ascensionAccounts.userId);
  const ids = members.map(m => m.userId);
  // held until the end, so nothing counted here can be traded or spent before it is deleted
  await client.select({ id: users.id }).from(users).where(inArray(users.id, ids)).orderBy(users.id).for('update');
  await client.select({ id: userCards.cardId }).from(userCards).where(inArray(userCards.userId, ids)).orderBy(userCards.userId, userCards.cardId).for('update');
  await client.select({ id: userDiscoteca.entryId }).from(userDiscoteca).where(inArray(userDiscoteca.userId, ids)).orderBy(userDiscoteca.userId, userDiscoteca.entryId).for('update');

  const now = await look(client, userId, id);
  const agreed = now.accounts.length === ids.length && now.accounts.every(a => members.some(m => m.userId === a.id && (m.asked || isEmpty(a))));
  const end = (values: Partial<Ascension>) => client.update(ascensions).set(values).where(eq(ascensions.id, id)).returning().then(rows => rows[0]!);
  if (!agreed || (now.refusal && now.refusal.reason !== 'poor')) return end({ status: 'changed' });
  if (now.prestige < promised) return end({ status: 'changed', received: now.prestige });

  // one that had nothing wasn't asked, so nothing happens to it
  await reset(client, members.filter(m => m.asked).map(m => m.userId));
  await client.update(users).set({ prestige: sql`${users.prestige} + ${now.prestige}` }).where(eq(users.id, userId));
  return end({ status: 'done', received: now.prestige });
}

// secondary collections are tags, never drawn. needs categories joined
const drawable = and(eq(subcategories.isSecondary, false), eq(categories.isHidden, false), isNull(categories.eventStartsAt), gt(subcategories.rarityModifier, 0),
  sql`EXISTS (SELECT 1 FROM card_subcategories cs WHERE cs."subcategoryId" = ${subcategories.id} AND cs."isMain")`);

export class PrestigeDB {
  static preview = maybeTransaction('previewAscension', (client, userId: number) => look(client, userId))

  // promised is what the player saw. with nobody else to ask, it is over right here
  static request = maybeTransaction('requestAscension', async (client, userId: number, promised: number): Promise<
    { ok: true; ascension: Ascension; accounts: (AscensionAccount & { asked: boolean })[] } | { ok: false; preview: AscensionPreview }
  > => {
    await takeTurns(client);
    const preview = await look(client, userId);
    if (preview.refusal || preview.prestige < promised) return { ok: false, preview };
    const [ascension] = await client.insert(ascensions).values({ userId, promised, expiresAt: new Date(Date.now() + ASCENSION_ANSWER_HOURS * 60 * 60 * 1000) }).returning();
    const accounts = preview.accounts.map(a => ({ ...a, asked: a.id === userId || !isEmpty(a) }));
    await client.insert(ascensionAccounts).values(accounts.map(({ id, asked }) => ({ ascensionId: ascension!.id, userId: id, asked, acceptedAt: asked && id !== userId ? null : new Date() })));
    if (accounts.some(a => a.asked && a.id !== userId)) return { ok: true, ascension: ascension!, accounts };
    await finish(client, ascension!);
    // answered right there, so there is nothing to tell them later
    const [done] = await client.update(ascensions).set({ notifiedAt: new Date() }).where(eq(ascensions.id, ascension!.id)).returning();
    return { ok: true, ascension: done!, accounts };
  })

  // undefined when it isn't waiting for this account
  static accept = maybeTransaction('acceptAscension', async (client, userId: number, id: number): Promise<Ascension | undefined> => {
    await takeTurns(client);
    const [ascension] = await client.select().from(ascensions).where(and(eq(ascensions.id, id), open()));
    if (!ascension) return;
    const [accepted] = await client.update(ascensionAccounts).set({ acceptedAt: new Date() })
      .where(and(eq(ascensionAccounts.ascensionId, id), eq(ascensionAccounts.userId, userId), isNull(ascensionAccounts.acceptedAt))).returning();
    if (!accepted) return;
    const [missing] = await client.select().from(ascensionAccounts).where(and(eq(ascensionAccounts.ascensionId, id), isNull(ascensionAccounts.acceptedAt))).limit(1);
    return missing ? ascension : finish(client, ascension);
  })

  static refuse = maybeTransaction('refuseAscension', async (client, userId: number, id: number): Promise<Ascension | undefined> => {
    await takeTurns(client);
    return client.update(ascensions).set({ status: 'refused', refusedBy: userId })
      .where(and(eq(ascensions.id, id), open(), ne(ascensions.userId, userId), sql`EXISTS (
        SELECT 1 FROM ascension_accounts a WHERE a."ascensionId" = ${id} AND a."userId" = ${userId} AND a."acceptedAt" IS NULL)`))
      .returning().then(rows => rows[0]);
  })

  // the player sees it right there, so there is nothing to tell them later
  static cancel = maybeTransaction('cancelAscension', async (client, userId: number, id: number): Promise<boolean> => {
    await takeTurns(client);
    return (await client.update(ascensions).set({ status: 'cancelled', notifiedAt: new Date() })
      .where(and(eq(ascensions.id, id), eq(ascensions.userId, userId), open())).returning({ id: ascensions.id })).length > 0;
  })

  static getMembers = maybeTransaction('getAscensionMembers', async (client, id: number) =>
    client.select({ id: users.id, displayName: users.displayName, asked: ascensionAccounts.asked, acceptedAt: ascensionAccounts.acceptedAt })
      .from(ascensionAccounts).innerJoin(users, eq(users.id, ascensionAccounts.userId))
      .where(eq(ascensionAccounts.ascensionId, id)).orderBy(users.id))

  // which of these still wait for this account's answer
  static getUnanswered = maybeTransaction('getUnansweredAscensions', async (client, userId: number, ids: number[]): Promise<number[]> =>
    ids.length ? (await client.select({ id: ascensions.id }).from(ascensions).innerJoin(ascensionAccounts, eq(ascensionAccounts.ascensionId, ascensions.id))
      .where(and(open(), inArray(ascensions.id, ids), eq(ascensionAccounts.userId, userId), isNull(ascensionAccounts.acceptedAt)))).map(a => a.id) : [])

  static getWaiting = maybeTransaction('getWaitingAscension', async (client, userId: number): Promise<Ascension | undefined> =>
    client.select().from(ascensions).where(and(eq(ascensions.userId, userId), open())).then(rows => rows[0]))

  // the last one this player asked for, however it ended
  static getLatest = maybeTransaction('getLatestAscension', async (client, userId: number): Promise<Ascension | undefined> =>
    client.select().from(ascensions).where(eq(ascensions.userId, userId)).orderBy(desc(ascensions.id)).limit(1).then(rows => rows[0]))

  static getAscension = maybeTransaction('getAscension', async (client, id: number): Promise<Ascension | undefined> =>
    client.select().from(ascensions).where(eq(ascensions.id, id)).then(rows => rows[0]))

  static expireOld = maybeTransaction('expireAscensions', async (client) => {
    await client.update(ascensions).set({ status: 'expired' }).where(and(eq(ascensions.status, 'waiting'), lte(ascensions.expiresAt, new Date())));
  })

  // the ones that ended and nobody was told about, each handed out once
  static claimEnded = maybeTransaction('claimEndedAscensions', async (client): Promise<Ascension[]> =>
    client.update(ascensions).set({ notifiedAt: new Date() }).where(and(isNull(ascensions.notifiedAt), ne(ascensions.status, 'waiting'))).returning())

  // expected is the level the player saw, so a second click can't buy the next one
  static buy = maybeTransaction('buyUpgrade', async (client, userId: number, id: UpgradeId, expected: number): Promise<{ ok: true; prestige: number } | { ok: false; reason: 'last' | 'poor' | 'changed' }> => {
    const price = upgradePrice(id, expected);
    if (price === undefined) return { ok: false, reason: 'last' };
    const column = users[LEVEL[id]];
    const [bought] = await client.update(users).set({
      prestige: sql`${users.prestige} - ${price}`,
      [LEVEL[id]]: expected + 1,
      ...(id === 'drawLimit' ? { maxDraws: sql`${users.maxDraws} + ${upgradeEffect(id, expected + 1) - upgradeEffect(id, expected)}` } : {}),
    }).where(and(eq(users.id, userId), eq(column, expected), sql`${users.prestige} >= ${price}`)).returning({ prestige: users.prestige });
    if (bought) return { ok: true, prestige: bought.prestige };
    const [user] = await client.select({ prestige: users.prestige }).from(users).where(eq(users.id, userId));
    return { ok: false, reason: (user?.prestige ?? 0) < price ? 'poor' : 'changed' };
  })

  // the ones sold for prestige, from the dearest
  static listDesigns = maybeTransaction('listPrestigeDesigns', async (client) =>
    client.select().from(storeItems).where(and(eq(storeItems.type, 'profile'), isNotNull(storeItems.prestigePrice))).orderBy(desc(storeItems.prestigePrice), storeItems.id))

  // it is put on right away. seenPrice is the one the player accepted, since staff can change it
  static buyDesign = maybeTransaction('buyDesign', async (client, userId: number, itemId: number, seenPrice: number): Promise<{ ok: true; prestige: number; title: string } | { ok: false; reason: 'owned' | 'changed' | 'poor' | 'not_found' }> => {
    const [user] = await client.select({ prestige: users.prestige }).from(users).where(eq(users.id, userId)).for('update');
    const [item] = await client.select().from(storeItems).where(and(eq(storeItems.id, itemId), eq(storeItems.type, 'profile')));
    if (!user || !item || item.prestigePrice === null) return { ok: false, reason: 'not_found' };
    const [owned] = await client.select({ id: boughtItems.id }).from(boughtItems).where(and(eq(boughtItems.userId, userId), eq(boughtItems.itemId, itemId)));
    if (owned) return { ok: false, reason: 'owned' };
    if (item.prestigePrice !== seenPrice) return { ok: false, reason: 'changed' };
    if (user.prestige < item.prestigePrice) return { ok: false, reason: 'poor' };
    const prestige = user.prestige - item.prestigePrice;
    await client.update(users).set({ prestige }).where(eq(users.id, userId));
    // without pricePaid, or it could be refunded for coins
    await client.insert(boughtItems).values({ userId, itemId });
    await client.update(userProfiles).set({ equipedProfileId: itemId }).where(eq(userProfiles.userId, userId));
    return { ok: true, prestige, title: item.title };
  })

  static listBoostable = maybeTransaction('listBoostable', async (client, { query, limit = 20, offset = 0 }: { query?: string; limit?: number; offset?: number }) => {
    const where = and(drawable, query ? sql`immutable_unaccent(${subcategories.name}) ilike immutable_unaccent(${`%${query}%`})` : undefined);
    const cardCount = sql<number>`(SELECT count(*)::int FROM ${cardSubcategories} WHERE ${cardSubcategories.subcategoryId} = ${subcategories.id})`;
    const rows = await client.select({ id: subcategories.id, name: subcategories.name, imageUrl: subcategories.imageUrl, categoryName: categories.name, cardCount })
      .from(subcategories).innerJoin(categories, eq(categories.id, subcategories.categoryId))
      .where(where).orderBy(subcategories.name, subcategories.id).limit(limit).offset(offset);
    const [counted] = await client.select({ total: count() }).from(subcategories).innerJoin(categories, eq(categories.id, subcategories.categoryId)).where(where);
    return { rows, total: counted!.total };
  })

  static setBoost = maybeTransaction('setBoost', async (client, userId: number, subcategoryId: number): Promise<'ok' | 'locked' | 'not_drawable'> => {
    const [found] = await client.select({ id: subcategories.id }).from(subcategories).innerJoin(categories, eq(categories.id, subcategories.categoryId))
      .where(and(eq(subcategories.id, subcategoryId), drawable));
    if (!found) return 'not_drawable';
    const changed = await client.update(users).set({ boostedSubcategoryId: subcategoryId }).where(and(eq(users.id, userId), gt(users.boostLevel, 0))).returning({ id: users.id });
    return changed.length > 0 ? 'ok' : 'locked';
  })
}
