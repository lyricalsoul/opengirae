import { test, expect, describe, beforeEach, afterEach } from "bun:test";
import { TestFixtures } from "@girae/tests";
import { eq } from "drizzle-orm";
import { db } from "../../index";
import { CardsDB } from "../../cards";
import { FoldersDB } from "../../folders";
import { PrestigeDB } from "../../prestige";
import { UsersDB } from "../../users";
import { VanitiesDB } from "../../vanities";
import { auditLogs } from "../../schemas/audit";
import { auctions, cardSubcategories, categories, hipotecaSessions, rarities, subcategories, subcategoryCompletionRewards, userCards, wishlist } from "../../schemas/cards";
import { userDiscoteca } from "../../schemas/discoteca";
import { folders } from "../../schemas/folders";
import { ascensions, ascensionAccounts } from "../../schemas/prestige";
import { tradeListings } from "../../schemas/tradeMarket";
import { linkedAccounts, userProfiles, users } from "../../schemas/users";
import { boughtItems, storeItems } from "../../schemas/vanities";

const DAY = 24 * 60 * 60 * 1000;

describe("ascending", () => {
  let fx: TestFixtures;
  beforeEach(() => { fx = new TestFixtures(); });
  afterEach(() => fx.cleanup());

  const account = async (values: Partial<typeof users.$inferInsert> = {}) => {
    const { id } = await fx.user({ displayName: "Test Ascending" });
    await db.update(users).set({ coins: 0, ...values }).where(eq(users.id, id));
    fx.onCleanup(async () => {
      await db.delete(ascensions).where(eq(ascensions.userId, id));
      await db.delete(ascensionAccounts).where(eq(ascensionAccounts.userId, id));
      for (const table of [userCards, userDiscoteca, subcategoryCompletionRewards, wishlist, boughtItems, tradeListings, folders, hipotecaSessions]) await db.delete(table).where(eq(table.userId, id));
    });
    return id;
  };
  const user = async (id: number) => (await UsersDB.getUserById(id))!;
  const rarityId = async (name: string) => (await db.select({ id: rarities.id }).from(rarities).where(eq(rarities.name, name)))[0]?.id ?? (await fx.rarity({ name })).id;
  const collection = async (size: number) => {
    const { id: categoryId } = await fx.category();
    const sub = await fx.subcategory({ categoryId, name: `Test Sub ${Bun.randomUUIDv7()}` });
    const cardIds: number[] = [];
    for (let i = 0; i < size; i++) cardIds.push((await fx.card({ name: `Test Card ${Bun.randomUUIDv7()}`, subcategoryId: sub.id, rarityId: await rarityId('Comum') })).id);
    return { id: sub.id, cardIds };
  };

  test("counts copies by rarity, the discoteca, coins and only the collections that are still complete", async () => {
    const id = await account({ coins: 1_000 });
    const whole = await collection(2);
    const broken = await collection(2);
    await db.insert(userCards).values([...whole.cardIds, broken.cardIds[0]!].map(cardId => ({ userId: id, cardId, count: 3 })));
    await db.insert(subcategoryCompletionRewards).values([{ userId: id, subcategoryId: whole.id, coinsAwarded: 777 }, { userId: id, subcategoryId: broken.id, coinsAwarded: 5_000 }]);
    await db.insert(userDiscoteca).values({ userId: id, entryId: (await fx.discotecaEntry({ rarityId: await rarityId('Lendário') })).id, count: 2 });

    const { accounts: [mine], points, prestige, refusal } = await PrestigeDB.preview(id);
    expect(mine).toMatchObject({ cards: { count: 9, points: 900 }, entries: { count: 2, points: 1_000 }, collections: { count: 1, points: 777 }, coins: 1_000 });
    expect({ points, prestige, refusal }).toEqual({ points: 3_677, prestige: 0, refusal: { reason: 'poor' } });
  });

  test("alone, it happens at once: what was collected goes, the rest stays", async () => {
    const id = await account({ coins: 140_000, usedDraws: 5, dailyStreak: 9, prestige: 2, rareLevel: 1 });
    const { id: subcategoryId, cardIds } = await collection(1);
    const [cardId] = cardIds as [number];
    await db.insert(userCards).values({ userId: id, cardId, count: 2, customEmoji: '🦆' });
    await db.insert(subcategoryCompletionRewards).values({ userId: id, subcategoryId, coinsAwarded: 150 });
    await db.insert(userDiscoteca).values({ userId: id, entryId: (await fx.discotecaEntry()).id, count: 1 });
    await db.insert(wishlist).values({ userId: id, cardId, position: 0 });
    await FoldersDB.create(id, { name: 'para depois' });
    await UsersDB.setFavoriteCard(id, cardId);
    await db.update(userProfiles).set({ reputation: 7, bio: 'oi' }).where(eq(userProfiles.userId, id));
    await db.insert(tradeListings).values({ userId: id, expiresAt: new Date(Date.now() + DAY) });
    const [item] = await db.insert(storeItems).values({ title: 'Test Ascend', description: '', price: 10, itemURL: 'x', type: 'background' }).returning();
    fx.onCleanup(async () => { await db.delete(boughtItems).where(eq(boughtItems.itemId, item!.id)); await db.delete(storeItems).where(eq(storeItems.id, item!.id)); });
    await db.insert(boughtItems).values({ userId: id, itemId: item!.id, pricePaid: 10 });

    const result = await PrestigeDB.request(id, 2);
    expect(result).toMatchObject({ ok: true, ascension: { status: 'done', received: 2 } });
    for (const table of [userCards, userDiscoteca, subcategoryCompletionRewards]) expect(await db.select().from(table).where(eq(table.userId, id))).toEqual([]);
    expect(await user(id)).toMatchObject({ coins: 0, prestige: 4, usedDraws: 5, dailyStreak: 9, rareLevel: 1, favoriteCardId: cardId });
    expect(await db.select().from(wishlist).where(eq(wishlist.userId, id))).toHaveLength(1);
    expect(await db.select().from(folders).where(eq(folders.userId, id))).toHaveLength(1);
    expect((await db.select().from(userProfiles).where(eq(userProfiles.userId, id)))[0]).toMatchObject({ reputation: 7, bio: 'oi' });
    expect((await db.select().from(tradeListings).where(eq(tradeListings.userId, id)))[0]!.status).toBe('cancelled');
    // still theirs, but the coins don't come back
    expect(await VanitiesDB.getBoughtItemIds(id)).toEqual([item!.id]);
    expect(await VanitiesDB.getRefundableItems(id)).toEqual([]);

    // and the collection pays again
    await db.insert(userCards).values({ userId: id, cardId, count: 1 });
    expect(await CardsDB.claimSubcategoryCompletionReward(id, subcategoryId)).toMatchObject({ ok: true });
  });

  test("connected accounts, now or before, go together, and only after each one says yes", async () => {
    const [me, now, before, empty, banned, stranger] = [await account({ coins: 100_000 }), await account({ coins: 30_000 }), await account({ coins: 10_000 }), await account(), await account({ coins: 500_000, isBanned: true }), await account({ coins: 50 })];
    for (const id of [now, before, empty, banned]) expect(await UsersDB.connectAccounts(me, id)).toBe('ok');
    await UsersDB.disconnectAccount(me, before);

    const preview = await PrestigeDB.preview(me);
    expect(preview.accounts.map(a => a.id)).toEqual([me, now, before, empty]);
    expect(preview).toMatchObject({ points: 140_000, prestige: 2 });

    const result = await PrestigeDB.request(me, 2);
    if (!result.ok) throw new Error('refused');
    const { id } = result.ascension;
    expect(result.accounts.map(a => a.asked)).toEqual([true, true, true, false]);
    expect(result.ascension.status).toBe('waiting');
    // nobody else can answer, nor the same account twice
    for (const other of [me, empty, banned, stranger]) expect(await PrestigeDB.accept(other, id)).toBeUndefined();
    expect((await PrestigeDB.accept(now, id))!.status).toBe('waiting');
    expect(await PrestigeDB.accept(now, id)).toBeUndefined();
    expect((await user(now)).coins).toBe(30_000);
    expect((await PrestigeDB.accept(before, id))!.status).toBe('done');

    expect(await Promise.all([me, now, before, empty, banned, stranger].map(async u => { const { coins, prestige, ascendedAt } = await user(u); return [coins, prestige, !!ascendedAt]; })))
      .toEqual([[0, 2, true], [0, 0, true], [0, 0, true], [0, 0, false], [500_000, 0, false], [50, 0, false]]);
  });

  test("two last answers at once pay once", async () => {
    const [me, a, b] = [await account({ coins: 40_000 }), await account({ coins: 1 }), await account({ coins: 1 })];
    await UsersDB.connectAccounts(me, a);
    await UsersDB.connectAccounts(me, b);
    const result = await PrestigeDB.request(me, 1);
    if (!result.ok) throw new Error('refused');
    const id = result.ascension.id;
    await Promise.all([a, a, b, b].map(u => PrestigeDB.accept(u, id)));
    expect((await user(me)).prestige).toBe(1);
    // ended and claimed once
    const claimed = await Promise.all([PrestigeDB.claimEnded(), PrestigeDB.claimEnded()]);
    expect(claimed.flat().filter(x => x.id === id)).toHaveLength(1);
  });

  const waiting = async (extra: Partial<typeof users.$inferInsert> = {}) => {
    const [me, alt] = [await account({ coins: 150_000 }), await account({ coins: 5, ...extra })];
    await UsersDB.connectAccounts(me, alt);
    const result = await PrestigeDB.request(me, 2);
    if (!result.ok) throw new Error('refused');
    return { me, alt, id: result.ascension.id };
  };

  test("refusing, cancelling and running out of time delete nothing", async () => {
    const refused = await waiting();
    expect(await PrestigeDB.refuse(refused.me, refused.id)).toBeUndefined();
    expect(await PrestigeDB.refuse(refused.alt, refused.id)).toMatchObject({ status: 'refused', refusedBy: refused.alt });
    const cancelled = await waiting();
    expect(await PrestigeDB.cancel(cancelled.alt, cancelled.id)).toBe(false);
    expect(await PrestigeDB.cancel(cancelled.me, cancelled.id)).toBe(true);
    const late = await waiting();
    await db.update(ascensions).set({ expiresAt: new Date(Date.now() - 1) }).where(eq(ascensions.id, late.id));
    for (const { me, alt, id } of [refused, cancelled, late]) {
      expect(await PrestigeDB.accept(alt, id)).toBeUndefined();
      expect([(await user(me)).coins, (await user(alt)).coins, (await user(me)).prestige]).toEqual([150_000, 5, 0]);
    }
    await PrestigeDB.expireOld();
    expect((await PrestigeDB.getAscension(late.id))!.status).toBe('expired');
  });

  test("stops when it would pay less than promised, and says how much", async () => {
    const { me, alt, id } = await waiting();
    await db.update(users).set({ coins: 40_000 }).where(eq(users.id, me));
    expect(await PrestigeDB.accept(alt, id)).toMatchObject({ status: 'changed', received: 1 });
    expect((await user(me)).coins).toBe(40_000);
  });

  test("stops when an account came in after the question, or an empty one no longer is", async () => {
    const joined = await waiting();
    await UsersDB.connectAccounts(joined.me, await account());
    expect(await PrestigeDB.accept(joined.alt, joined.id)).toMatchObject({ status: 'changed', received: null });

    const [me, alt, empty] = [await account({ coins: 150_000 }), await account({ coins: 5 }), await account()];
    for (const other of [alt, empty]) await UsersDB.connectAccounts(me, other);
    const result = await PrestigeDB.request(me, 2);
    if (!result.ok) throw new Error('refused');
    await db.update(users).set({ coins: 9 }).where(eq(users.id, empty));
    expect(await PrestigeDB.accept(alt, result.ascension.id)).toMatchObject({ status: 'changed' });
    expect((await user(empty)).coins).toBe(9);
  });

  test("what gets in the way, on any of the accounts", async () => {
    const pair = async (values: Partial<typeof users.$inferInsert> = {}) => {
      const [me, alt] = [await account({ coins: 50_000 }), await account({ coins: 5, ...values })];
      await UsersDB.connectAccounts(me, alt);
      return [me, alt] as const;
    };
    const refusal = async (id: number) => (await PrestigeDB.preview(id)).refusal;
    const ascendedAt = new Date(Date.now() - 29 * DAY);
    const [recent, recentAlt] = await pair({ ascendedAt });
    expect(await refusal(recent)).toEqual({ reason: 'recent', userId: recentAlt, until: new Date(ascendedAt.getTime() + 30 * DAY) });
    await db.update(users).set({ ascendedAt: new Date(Date.now() - 31 * DAY) }).where(eq(users.id, recentAlt));
    expect(await refusal(recent)).toBeUndefined();

    const [bidder, bidderAlt] = await pair();
    const cardId = (await fx.card({ name: `Test Card ${Bun.randomUUIDv7()}` })).id;
    const [auction] = await db.insert(auctions).values({
      sellerId: await account(), cardId, tradable: true, startingBid: 1, capPrice: 3, bidIncrement: 1, overtimeIncrement: 1,
      currentBid: 1, currentBidderId: bidderAlt, expiresAt: new Date(Date.now() + DAY),
    }).returning();
    fx.onCleanup(async () => { await db.delete(auctions).where(eq(auctions.id, auction!.id)); });
    expect(await refusal(bidder)).toEqual({ reason: 'auction', userId: bidderAlt });

    const [held, heldAlt] = await pair();
    await db.insert(hipotecaSessions).values({ userId: heldAlt, staffId: held, savedLuckModifier: 100 });
    expect(await refusal(held)).toEqual({ reason: 'hipoteca', userId: heldAlt });

    const [asked, askedAlt] = await pair();
    expect(await PrestigeDB.request(asked, 1)).toMatchObject({ ok: true });
    expect(await refusal(askedAlt)).toEqual({ reason: 'busy', userId: askedAlt });
    expect(await PrestigeDB.request(asked, 1)).toMatchObject({ ok: false, preview: { refusal: { reason: 'busy' } } });
  });

  test("linking adds the prestige up, keeps the best upgrades and ends an open request", async () => {
    const at = new Date(Date.now() - DAY);
    const main = await account({ prestige: 3, drawLimitLevel: 1, maxDraws: 32, ascendedAt: new Date(Date.now() - 9 * DAY) });
    const { me: secondary, id } = await waiting();
    await db.update(users).set({ prestige: 4, drawLimitLevel: 3, rareLevel: 2, ascendedAt: at }).where(eq(users.id, secondary));
    await db.update(userProfiles).set({ ownsEdgy: true }).where(eq(userProfiles.userId, secondary));
    fx.onCleanup(async () => { await db.delete(auditLogs).where(eq(auditLogs.actorUserId, main)); });

    await UsersDB.mergeUsers(main, secondary);
    // 24, 2 from the streak and 18 from the last level
    expect(await user(main)).toMatchObject({ prestige: 7, drawLimitLevel: 3, maxDraws: 44, rareLevel: 2, ascendedAt: at });
    expect((await db.select().from(userProfiles).where(eq(userProfiles.userId, main)))[0]!.ownsEdgy).toBe(true);
    expect(await PrestigeDB.getAscension(id)).toMatchObject({ status: 'changed', userId: main });

    const undone = await UsersDB.undoLastMergeForUser(main, main);
    if (!undone.ok) throw new Error('not undone');
    const back = undone.newSecondaryUserId;
    fx.onCleanup(async () => {
      await db.delete(linkedAccounts).where(eq(linkedAccounts.userId, back));
      await db.delete(userProfiles).where(eq(userProfiles.userId, back));
      await db.delete(users).where(eq(users.id, back));
    });
    expect([(await user(main)).prestige, (await user(back)).prestige, (await user(back)).ascendedAt]).toEqual([3, 4, at]);
  });
});

describe("the prestige shop", () => {
  let fx: TestFixtures;
  beforeEach(() => { fx = new TestFixtures(); });
  afterEach(() => fx.cleanup());
  const player = async (values: Partial<typeof users.$inferInsert>) => {
    const { id } = await fx.user({ displayName: "Test Shop" });
    if (Object.keys(values).length) await db.update(users).set(values).where(eq(users.id, id));
    return id;
  };

  test("a level is bought once, however many times it is clicked", async () => {
    const id = await player({ prestige: 13, maxDraws: 26 });
    const clicks = await Promise.all([1, 2, 3].map(() => PrestigeDB.buy(id, 'drawLimit', 0)));
    expect(clicks.filter(c => c.ok)).toEqual([{ ok: true, prestige: 9 }]);
    expect(await UsersDB.getUserById(id)).toMatchObject({ prestige: 9, drawLimitLevel: 1, maxDraws: 32 });
    expect(await PrestigeDB.buy(id, 'drawLimit', 1)).toEqual({ ok: true, prestige: 1 });
    expect(await PrestigeDB.buy(id, 'drawLimit', 2)).toEqual({ ok: false, reason: 'poor' });
    expect(await PrestigeDB.buy(id, 'drawLimit', 3)).toEqual({ ok: false, reason: 'last' });
    expect((await UsersDB.getUserById(id))!.maxDraws).toBe(38);
  });

  test("edgy is bought once and put on", async () => {
    const id = await player({ prestige: 9 });
    expect(await PrestigeDB.buyEdgy(id)).toEqual({ ok: true, prestige: 4 });
    expect(await PrestigeDB.buyEdgy(id)).toEqual({ ok: false, reason: 'owned' });
    expect((await db.select().from(userProfiles).where(eq(userProfiles.userId, id)))[0]).toMatchObject({ ownsEdgy: true, profileTheme: 'flip3d_profile' });
    expect(await PrestigeDB.buyEdgy(await player({ prestige: 4 }))).toEqual({ ok: false, reason: 'poor' });
  });

  test("the collection can only be picked with the upgrade, and follows a merge", async () => {
    const id = await player({});
    const { id: categoryId } = await fx.category();
    const [from, to] = [await fx.subcategory({ categoryId, name: `A ${Bun.randomUUIDv7()}` }), await fx.subcategory({ categoryId, name: `B ${Bun.randomUUIDv7()}` })];
    expect(await PrestigeDB.setBoost(id, from.id)).toBe('not_drawable'); // still without cards
    const { id: cardId } = await fx.card({ name: `Test Card ${Bun.randomUUIDv7()}`, subcategoryId: from.id });
    expect(await PrestigeDB.setBoost(id, from.id)).toBe('locked');
    await db.update(users).set({ boostLevel: 1 }).where(eq(users.id, id));
    expect(await PrestigeDB.setBoost(id, from.id)).toBe('ok');
    expect(await PrestigeDB.setBoost(id, 2_000_000_000)).toBe('not_drawable');
    const listed = async () => (await PrestigeDB.listBoostable({ query: from.name })).total;
    expect(await listed()).toBe(1);
    await db.update(subcategories).set({ rarityModifier: 0 }).where(eq(subcategories.id, from.id));
    expect([await listed(), await PrestigeDB.setBoost(id, from.id)]).toEqual([0, 'not_drawable']);
    await db.update(subcategories).set({ rarityModifier: 100 }).where(eq(subcategories.id, from.id));
    await db.update(categories).set({ isHidden: true }).where(eq(categories.id, categoryId));
    expect([await listed(), await PrestigeDB.setBoost(id, from.id)]).toEqual([0, 'not_drawable']);
    await CardsDB.mergeSubcategory(from.id, to.id);
    expect(await db.select().from(cardSubcategories).where(eq(cardSubcategories.cardId, cardId))).toMatchObject([{ subcategoryId: to.id, isMain: true }]);
    expect((await UsersDB.getUserById(id))!.boostedSubcategoryId).toBe(to.id);
  });
});
