import { test, expect, describe, beforeAll, afterAll, afterEach, spyOn } from "bun:test";
import { eq } from "drizzle-orm";
import { TestFixtures } from "@girae/tests";
import { db } from "../../index";
import { CardsDB } from "../../cards";
import { EventsDB } from "../../events";
import { eventState } from "../../eventRules";
import { FoldersDB } from "../../folders";
import { GachaLogic } from "../../gacha";
import { PrestigeDB } from "../../prestige";
import { StorefrontDB } from "../../storefront";
import { WantedDB } from "../../wanted";
import { cardDrawHistory, categories, subcategories, subcategoryCompletionRewards, userCards } from "../../schemas/cards";
import { storefront } from "../../schemas/storefront";
import { users } from "../../schemas/users";

const HOUR = 60 * 60 * 1000;
const at = (hours: number) => new Date(Date.now() + hours * HOUR);

describe("events", () => {
  const fx = new TestFixtures();
  const tag = `Evt ${Date.now()}`;
  let userId: number, normalId: number, normalSub: number, normalCard: number;
  let active: number, activeSub: number, activeCard: number;
  let future: number, futureSub: number, futureCard: number;

  const event = async (name: string, startsAt: Date, endsAt: Date) => {
    const made = await EventsDB.create({ name: `${tag} ${name}`, emoji: '🎆', drawImageUrl: null, startsAt, endsAt });
    if (!made.ok) throw new Error(made.reason);
    fx.onCleanup(async () => { await db.delete(categories).where(eq(categories.id, made.id)); });
    return made.id;
  };

  beforeAll(async () => {
    userId = (await fx.user({ displayName: "Test Events" })).id;
    await db.update(users).set({ maxDraws: 10000 }).where(eq(users.id, userId));
    fx.onCleanup(async () => {
      await db.delete(cardDrawHistory).where(eq(cardDrawHistory.userId, userId));
      await db.delete(subcategoryCompletionRewards).where(eq(subcategoryCompletionRewards.userId, userId));
      await db.delete(userCards).where(eq(userCards.userId, userId));
    });
    const legendary = (await CardsDB.getRarityByName('Lendário'))!.id;
    normalId = (await fx.category({ name: `${tag} normal`, emoji: '⭐️' })).id;
    normalSub = (await fx.subcategory({ categoryId: normalId, name: `${tag} aespa` })).id;
    normalCard = (await fx.card({ name: `${tag} Karina`, subcategoryId: normalSub })).id;
    active = await event('active', at(-1), at(1));
    activeSub = (await fx.subcategory({ categoryId: active, name: `${tag} AESPA` })).id;
    activeCard = (await fx.card({ name: `${tag} Winter`, subcategoryId: activeSub, rarityId: legendary })).id;
    future = await event('future', at(1), at(2));
    futureSub = (await fx.subcategory({ categoryId: future, name: `${tag} aespa` })).id;
    futureCard = (await fx.card({ name: `${tag} Giselle`, subcategoryId: futureSub, rarityId: legendary })).id;
  });
  afterAll(() => fx.cleanup());

  test("the state follows the dates", () => {
    const dates = { eventStartsAt: at(0), eventEndsAt: at(2) };
    expect(eventState({ eventStartsAt: null, eventEndsAt: null })).toBeUndefined();
    expect(eventState(dates, at(-1))).toBe('scheduled');
    expect(eventState(dates, at(1))).toBe('active');
    expect(eventState(dates, dates.eventEndsAt)).toBe('ended');
  });

  test("an end before the start and a name already taken are refused", async () => {
    const input = { name: `${tag} active`, emoji: '🎆', drawImageUrl: null, startsAt: at(1), endsAt: at(2) };
    expect(await EventsDB.create(input)).toEqual({ ok: false, reason: 'name' });
    expect(await EventsDB.create({ ...input, endsAt: at(1 - 1) })).toEqual({ ok: false, reason: 'dates' });
    expect(await EventsDB.update(active, { endsAt: at(-5) })).toEqual({ ok: false, reason: 'dates' });
    expect(await EventsDB.update(normalId, { endsAt: at(5) })).toEqual({ ok: false, reason: 'not_found' });
  });

  test("a collection of an event is linked to the normal one with the same name, and only to normal ones", async () => {
    expect((await CardsDB.getSubcategory(activeSub))!.appearsInId).toBe(normalSub);
    expect((await CardsDB.getSubcategory(normalSub))!.appearsInId).toBeNull();
    expect(await EventsDB.link(activeSub, futureSub)).toBe(false);
    expect(await EventsDB.link(normalSub, normalSub)).toBe(false);
    expect(await EventsDB.link(activeSub, null)).toBe(true);
    expect(await EventsDB.link(activeSub, normalSub)).toBe(true);
    expect((await EventsDB.getShownIn(normalSub)).map(e => e.id)).toEqual([active]);
    const { collections } = (await EventsDB.get(active))!;
    expect(collections).toMatchObject([{ id: activeSub, cardCount: 1, appearsInId: normalSub, appearsInName: `${tag} aespa` }]);
    expect((await EventsDB.list()).find(e => e.id === active)).toMatchObject({ collectionCount: 1, cardCount: 1 });
  });

  test("cards added by name go to the collection of their own category", async () => {
    const category = (await CardsDB.getCategory(active))!;
    await CardsDB.updateSubcategory(activeSub, { name: `${tag} aespa` });
    expect((await CardsDB.getSubcategoryByName(`${tag} aespa`))!.id).toBe(normalSub);
    expect((await CardsDB.getSubcategoryByName(`${tag} aespa`, category))!.id).toBe(activeSub);
    expect((await CardsDB.getOrCreateSubcategory(`${tag} aespa`, active))!.id).toBe(activeSub);
    expect((await CardsDB.getOrCreateSubcategory(`${tag} aespa`, normalId))!.id).toBe(normalSub);
  });

  test("before the first start only staff find the cards", async () => {
    const names = async (forStaff?: boolean) => (await CardsDB.searchCardsByName(tag, 100, forStaff)).map(c => c.id);
    expect(await names()).not.toContain(futureCard);
    expect(await names()).toContain(activeCard);
    expect(await names(true)).toContain(futureCard);
    expect((await CardsDB.searchSubcategoriesByName(tag)).map(s => s.id)).not.toContain(futureSub);
    expect((await CardsDB.searchSubcategoriesByName(tag, 100, true)).map(s => s.id)).toContain(futureSub);
    expect((await CardsDB.searchCategoriesByName(tag)).map(c => c.id)).not.toContain(future);
    expect((await CardsDB.searchAllCardsPaginated({ query: tag })).rows.map(c => c.id)).not.toContain(futureCard);
    expect((await CardsDB.getUserCollectionProgress(userId, { query: tag })).rows.map(r => r.subcategoryId).sort()).toEqual([normalSub, activeSub].sort());
    expect(await CardsDB.getCardsInSubcategoryForUserFiltered(futureSub, userId, { limit: 10, offset: 0 })).toEqual([]);
    expect(await CardsDB.addToWishlist(userId, [futureCard])).toEqual([]);
    const { id } = (await FoldersDB.create(userId, { name: 'evt', kind: 'cards' }) as { folder: { id: number } }).folder;
    expect(await FoldersDB.addItems(userId, id, [futureCard])).toMatchObject({ ok: false, reason: 'unknown' });
    await FoldersDB.remove(userId, id);
  });

  test("nothing is announced before the start, and it isn't lost", async () => {
    expect(await CardsDB.claimUnannouncedSubcategories(at(1), [futureSub])).toEqual([]);
    expect(await CardsDB.claimUnannouncedCards(at(1), [futureCard])).toEqual([]);
    expect((await CardsDB.getCard(futureCard))!.announcedAt).toBeNull();
  });

  describe("draws", () => {
    afterEach(() => { random?.mockRestore(); });
    let random: ReturnType<typeof spyOn>;
    const roll = (value: number) => { random = spyOn(Math, 'random').mockReturnValue(value); };

    test("only events that are on and have cards are offered", async () => {
      const empty = await event('empty', at(-1), at(1));
      const ids = (await EventsDB.getActive()).map(e => e.id);
      expect(ids).toContain(active);
      expect(ids).not.toContain(future);
      expect(ids).not.toContain(empty);
    });

    test("half of the time the event comes, and the other half brings one collection of each normal category", async () => {
      roll(0.5);
      expect(await GachaLogic.rollOptions(active, 100)).toMatchObject({ state: 'ok', missed: false, options: [{ id: activeSub, categoryId: active, emoji: '🎆' }] });
      random.mockRestore();
      roll(0.4999);
      const missed = await GachaLogic.rollOptions(active, 100);
      if (missed?.state !== 'ok') throw new Error('over');
      expect(missed.missed).toBe(true);
      const from = missed.options.map(o => o.categoryId);
      expect(from).toContain(normalId);
      expect(from).not.toContain(active);
      expect(new Set(from).size).toBe(from.length);
    });

    test("three collections at most, and none from outside when the event comes", async () => {
      for (const n of [1, 2, 3]) await fx.card({ name: `${tag} extra ${n}`, subcategoryId: (await fx.subcategory({ categoryId: active, name: `${tag} extra ${n}` })).id });
      roll(0.6);
      const rolled = await GachaLogic.rollOptions(active, 100);
      if (rolled?.state !== 'ok') throw new Error('over');
      expect(rolled.options.map(o => o.categoryId)).toEqual([active, active, active]);
    });

    test("an event that isn't on is over", async () => {
      expect(await GachaLogic.rollOptions(future, 100)).toMatchObject({ state: 'over', name: `${tag} future` });
    });

    test("many at once: both halves, each with the category it came from, and the draws are spent", async () => {
      const { draws } = await GachaLogic.runBulkDraws(userId, Array(200).fill(active), 100, 1);
      const inside = draws.filter(d => d.categoryId === active).length;
      expect(draws.length).toBeGreaterThan(190);
      expect(inside / draws.length).toBeGreaterThan(0.3);
      expect(inside / draws.length).toBeLessThan(0.7);
      expect(draws.every(d => d.categoryId === active ? d.categoryEmoji === '🎆' : d.categoryEmoji !== '🎆')).toBe(true);
      await db.delete(cardDrawHistory).where(eq(cardDrawHistory.userId, userId));
      await db.delete(subcategoryCompletionRewards).where(eq(subcategoryCompletionRewards.userId, userId));
      await db.delete(userCards).where(eq(userCards.userId, userId));
    });

    test("a collection that is only a tag is never offered", async () => {
      const tagOnly = (await fx.subcategory({ categoryId: normalId, name: `${tag} tag` })).id;
      await CardsDB.updateSubcategory(tagOnly, { isSecondary: true });
      const rolled = await GachaLogic.rollOptions(normalId, 100);
      expect(rolled?.state === 'ok' && rolled.options.map(o => o.id)).toEqual([normalSub]);
    });

    test("cards tagged with a normal category are drawn together, and the ones without it by their collection", async () => {
      const gala = await event('gala', at(-1), at(1));
      const made = [];
      for (const n of [1, 2]) {
        const sub = (await fx.subcategory({ categoryId: gala, name: `${tag} group ${n}` })).id;
        made.push({ sub, card: (await fx.card({ name: `${tag} member ${n}`, subcategoryId: sub })).id });
      }
      // typed without capitals, and the second card finds the same one
      const theme = (await CardsDB.getOrCreateSubcategory(`${tag} NORMAL`, gala, true))!;
      expect(theme).toMatchObject({ name: `${tag} normal`, isSecondary: true, appearsInId: null });
      expect((await CardsDB.getOrCreateSubcategory(`${tag} normal`, gala, true))!.id).toBe(theme.id);
      fx.onCleanup(async () => { await db.delete(subcategories).where(eq(subcategories.id, theme.id)); });
      const offered = async () => {
        roll(0.6);
        const rolled = await GachaLogic.rollOptions(gala, 100);
        random.mockRestore();
        return rolled?.state === 'ok' ? rolled.options.map(o => o.id).sort() : [];
      };

      await CardsDB.setCardSubcategories(made[0]!.card, made[0]!.sub, [theme.id]);
      expect(await offered()).toEqual([theme.id, made[1]!.sub].sort());
      await CardsDB.setCardSubcategories(made[1]!.card, made[1]!.sub, [theme.id]);
      expect(await offered()).toEqual([theme.id]);
      expect((await GachaLogic.getCardsForDraw(theme.id)).map(c => c.id).sort()).toEqual(made.map(m => m.card).sort());

      const { draws } = await GachaLogic.runBulkDraws(userId, Array(60).fill(gala), 100, 1);
      const inside = draws.filter(d => d.categoryId === gala);
      expect(new Set(inside.map(d => d.card.id)).size).toBe(2);

      expect(await CardsDB.getSecondarySubcategoryNames(made[0]!.card)).toEqual([]);
      expect(await CardsDB.getSecondarySubcategoryNames(made[0]!.card, true)).toEqual([`${tag} normal`]);
      expect((await EventsDB.get(gala))!.collections.map(c => c.id)).not.toContain(theme.id);
      await db.delete(cardDrawHistory).where(eq(cardDrawHistory.userId, userId));
      await db.delete(subcategoryCompletionRewards).where(eq(subcategoryCompletionRewards.userId, userId));
      await db.delete(userCards).where(eq(userCards.userId, userId));
    });

    test("other categories never bring cards of an event", async () => {
      const { draws } = await GachaLogic.runBulkDraws(userId, Array(20).fill(normalId), 100, 1);
      expect(draws.every(d => d.categoryId === normalId)).toBe(true);
      await db.delete(cardDrawHistory).where(eq(cardDrawHistory.userId, userId));
    });
  });

  test("a complete collection of an event pays nothing", async () => {
    await db.delete(userCards).where(eq(userCards.userId, userId));
    const { completedSubcategories } = await CardsDB.addUserCard(userId, activeCard, 1) as any;
    expect(completedSubcategories).toEqual([]);
    expect(await CardsDB.claimSubcategoryCompletionReward(userId, activeSub)).toEqual({ ok: false, reason: 'not_complete' });
  });

  test("ascending: cards of events are worth nothing and stay", async () => {
    await db.delete(userCards).where(eq(userCards.userId, userId));
    await db.update(users).set({ coins: 0 }).where(eq(users.id, userId));
    await db.insert(userCards).values([{ userId, cardId: activeCard, count: 500 }]);
    expect(await PrestigeDB.preview(userId)).toMatchObject({ points: 0, refusal: { reason: 'poor' } });
    await db.insert(userCards).values([{ userId, cardId: normalCard, count: 1 }]);
    await db.update(users).set({ coins: 50_000_000 }).where(eq(users.id, userId));
    const { prestige } = await PrestigeDB.preview(userId);
    const asked = await PrestigeDB.request(userId, prestige);
    if (!asked.ok) throw new Error(asked.preview.refusal?.reason);
    fx.onCleanup(async () => { const { ascensions, ascensionAccounts } = await import("../../schemas/prestige");
      await db.delete(ascensionAccounts).where(eq(ascensionAccounts.ascensionId, asked.ascension.id));
      await db.delete(ascensions).where(eq(ascensions.id, asked.ascension.id)); });
    expect(asked.ascension.status).toBe('done');
    expect(await db.select({ cardId: userCards.cardId, count: userCards.count }).from(userCards).where(eq(userCards.userId, userId))).toEqual([{ cardId: activeCard, count: 500 }]);
  });

  test("the store, the wanted card and the boost leave events out", async () => {
    const [before] = await db.select().from(storefront);
    for (let i = 0; i < 5; i++) {
      await StorefrontDB.refresh();
      const { cardIds } = await StorefrontDB.getState();
      expect(cardIds).not.toContain(activeCard);
      expect(cardIds).not.toContain(futureCard);
    }
    await db.update(storefront).set({ cardIds: before!.cardIds, entryIds: before!.entryIds, refreshedAt: before!.refreshedAt });
    const wanted = await WantedDB.eligibleCardIds();
    expect(wanted).toContain(normalCard);
    expect(wanted).not.toContain(activeCard);
    expect((await PrestigeDB.listBoostable({ query: tag, limit: 50 })).rows.map(r => r.id)).toEqual([normalSub]);
  });

  test("ending it now, and bringing it back without hiding what players already saw", async () => {
    expect(await EventsDB.end(future)).toBe(false);
    expect(await EventsDB.end(active)).toBe(true);
    expect(await EventsDB.getState(active)).toBe('ended');
    expect((await CardsDB.searchCardsByName(tag)).map(c => c.id)).toContain(activeCard);
    expect((await EventsDB.getShownIn(normalSub)).map(e => e.id)).toEqual([active]);
    expect(await EventsDB.update(active, { startsAt: at(10), endsAt: at(20) })).toEqual({ ok: true });
    expect(await EventsDB.getState(active)).toBe('scheduled');
    expect((await CardsDB.searchCardsByName(tag)).map(c => c.id)).toContain(activeCard);
    // one that never started moves with its date
    expect(await EventsDB.update(future, { startsAt: at(-1) })).toEqual({ ok: true });
    expect((await CardsDB.searchCardsByName(tag)).map(c => c.id)).toContain(futureCard);
  });

  test("merging the normal collection moves the link", async () => {
    const other = (await fx.subcategory({ categoryId: normalId, name: `${tag} aespa 2` })).id;
    await CardsDB.mergeSubcategory(normalSub, other);
    expect((await CardsDB.getSubcategory(activeSub))!.appearsInId).toBe(other);
  });
});
