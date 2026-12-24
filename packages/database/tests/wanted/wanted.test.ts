import { test, expect, describe, beforeEach, afterEach } from "bun:test";
import { TestFixtures, seedWanted, seedWantedFunds, setWantedFunds } from "@girae/tests";
import { and, eq } from "drizzle-orm";
import { db } from "../../index";
import { CardsDB } from "../../cards";
import { EconomyDB } from "../../economy";
import { UsersDB } from "../../users";
import { AllocationId } from "../../schemas/economy";
import { categories, userCards } from "../../schemas/cards";
import { users } from "../../schemas/users";
import { wantedCards, wantedClaims } from "../../schemas/wanted";
import { WANTED_REWARD } from "../../constants";
import { WantedDB, daysLeft, wantedWeek } from "../../wanted";

test.each([
  ["2026-12-28T03:00:00Z", "2026-12-28T03:00:00Z"],
  ["2026-12-28T02:59:59Z", "2026-12-21T03:00:00Z"],
  ["2026-12-27T23:00:00Z", "2026-12-21T03:00:00Z"],
  ["2026-12-30T12:00:00Z", "2026-12-28T03:00:00Z"],
])("the week of %s starts at %s, monday midnight in brasília", (at, start) => {
  const { startsAt, endsAt } = wantedWeek(new Date(at));
  expect(startsAt).toEqual(new Date(start));
  expect(endsAt.getTime() - startsAt.getTime()).toBe(7 * 24 * 60 * 60 * 1000);
});

test.each([[7 * 24 - 0.1, 7], [24.1, 1], [23, 0], [0.1, 0]])("with %d hours to go, %d days are left", (hours, days) => {
  expect(daysLeft(new Date(Date.now() + hours * 60 * 60 * 1000))).toBe(days);
});

describe("WantedDB", () => {
  let fx: TestFixtures;
  let a: number, b: number, cardId: number, categoryId: number;
  const portion = () => EconomyDB.getAllocatedPortion(AllocationId.PROCURASE);
  const coins = async (id: number) => (await UsersDB.getUserById(id))!.coins;
  const owned = async (userId: number) =>
    (await db.select().from(userCards).where(and(eq(userCards.userId, userId), eq(userCards.cardId, cardId))))[0]?.count ?? 0;

  beforeEach(async () => {
    fx = new TestFixtures();
    a = (await fx.user({ displayName: "Wanted A" })).id;
    b = (await fx.user({ displayName: "Wanted B" })).id;
    categoryId = (await fx.category({ name: `Wanted ${Bun.randomUUIDv7()}` })).id;
    const subcategoryId = (await fx.subcategory({ categoryId, name: `Wanted ${Bun.randomUUIDv7()}` })).id;
    cardId = (await fx.card({ name: "Wanted Card", subcategoryId })).id;
    await seedWantedFunds(fx, WANTED_REWARD * 3);
    fx.onCleanup(async () => {
      for (const id of [a, b]) {
        await db.delete(wantedClaims).where(eq(wantedClaims.userId, id));
        await db.delete(userCards).where(eq(userCards.userId, id));
      }
    });
  });
  afterEach(() => fx.cleanup());

  test("handing in takes one copy and pays from the portion and the treasury", async () => {
    const wanted = await seedWanted(fx, cardId);
    await fx.ownCard(a, cardId, 2);
    const [had, before] = [await coins(a), await EconomyDB.getState()];
    expect(await WantedDB.handIn(a, wanted.id)).toEqual({ ok: true, reward: WANTED_REWARD });
    expect(await owned(a)).toBe(1);
    expect(await coins(a)).toBe(had + WANTED_REWARD);
    expect(await portion()).toBe(WANTED_REWARD * 2);
    const after = await EconomyDB.getState();
    expect(before.treasuryBalance - after.treasuryBalance).toBe(WANTED_REWARD);
    expect(before.lastSyncedTreasuryBalance - after.lastSyncedTreasuryBalance).toBe(WANTED_REWARD);
    expect(await WantedDB.handIn(a, wanted.id)).toEqual({ ok: false, reason: 'already' });
    expect(await owned(a)).toBe(1);
  });

  test("two hand-ins at once by the same account pay once", async () => {
    const wanted = await seedWanted(fx, cardId);
    await fx.ownCard(a, cardId, 2);
    const had = await coins(a);
    const results = await Promise.all([1, 2, 3].map(() => WantedDB.handIn(a, wanted.id)));
    expect(results.filter(r => r.ok)).toHaveLength(1);
    expect(await owned(a)).toBe(1);
    expect(await coins(a)).toBe(had + WANTED_REWARD);
  });

  test("with money for one reward, the second account keeps its card", async () => {
    const wanted = await seedWanted(fx, cardId);
    await setWantedFunds(WANTED_REWARD);
    await fx.ownCard(a, cardId, 1);
    await fx.ownCard(b, cardId, 1);
    const results = await Promise.all([a, b].map(id => WantedDB.handIn(id, wanted.id)));
    expect(results.filter(r => r.ok)).toHaveLength(1);
    expect(results.find(r => !r.ok)).toEqual({ ok: false, reason: 'no_funds' });
    expect(await owned(a) + await owned(b)).toBe(1);
    expect(await portion()).toBe(0);
  });

  test("it refuses a finished week, a missing card and a banned player, and moves nothing", async () => {
    const wanted = await seedWanted(fx, cardId);
    expect(await WantedDB.handIn(a, wanted.id)).toEqual({ ok: false, reason: 'not_owned' });
    await fx.ownCard(a, cardId, 1);
    expect(await WantedDB.handIn(a, wanted.id, wanted.endsAt)).toEqual({ ok: false, reason: 'over' });
    await db.update(users).set({ isBanned: true }).where(eq(users.id, a));
    expect(await WantedDB.handIn(a, wanted.id)).toEqual({ ok: false, reason: 'banned' });
    expect(await owned(a)).toBe(1);
    expect(await portion()).toBe(WANTED_REWARD * 3);
  });

  test("getOpen tells what this player can do", async () => {
    const wanted = await seedWanted(fx, cardId);
    await fx.ownCard(a, cardId, 1);
    expect(await WantedDB.getOpen(a)).toMatchObject({ id: wanted.id, cardId, reward: WANTED_REWARD, owned: 1, refusal: null });
    await WantedDB.handIn(a, wanted.id);
    expect(await WantedDB.getOpen(a)).toMatchObject({ owned: 0, refusal: 'already' });
    expect(await WantedDB.getOpen(b)).toMatchObject({ refusal: 'not_owned' });
    await setWantedFunds(WANTED_REWARD - 1);
    expect(await WantedDB.getOpen(b)).toMatchObject({ refusal: 'no_funds' });
  });

  test("more players at once than there are connections", async () => {
    await seedWanted(fx, cardId);
    const all = await Promise.all(Array.from({ length: 40 }, () => WantedDB.getOpen(a)));
    expect(all.every(w => w?.cardId === cardId)).toBe(true);
  });

  test("selling and handing in the same card at once doesn't deadlock", async () => {
    const wanted = await seedWanted(fx, cardId);
    await setWantedFunds(WANTED_REWARD * 100);
    for (let i = 0; i < 25; i++) {
      await fx.ownCard(a, cardId, 2);
      await Promise.all([WantedDB.handIn(a, wanted.id), CardsDB.discardUserCards(a, [cardId])]);
      await db.delete(wantedClaims).where(eq(wantedClaims.userId, a));
      await db.delete(userCards).where(eq(userCards.userId, a));
    }
  });

  // a year no real pick will reach
  const monday = new Date("2091-01-01T12:00:00Z");
  const pick = async (at = monday) => {
    const picked = await WantedDB.pick(at);
    if (picked) fx.onCleanup(async () => { await db.delete(wantedCards).where(eq(wantedCards.id, picked.id)); });
    return picked;
  };

  test("a week gets one card, however many times the job runs", async () => {
    const picks = await Promise.all([pick(), pick(), pick()]);
    expect(picks.filter(Boolean)).toHaveLength(1);
    expect(picks.find(Boolean)!.endsAt).toEqual(wantedWeek(monday).endsAt);
  });

  test("no pick when the portion can't pay one reward", async () => {
    await setWantedFunds(WANTED_REWARD - 1);
    expect(await pick()).toBeNull();
  });

  test("only rare, drawable cards that were never wanted are eligible", async () => {
    const eligible = async () => (await WantedDB.eligibleCardIds()).includes(cardId);
    expect(await eligible()).toBe(true);
    await fx.ownCard(a, cardId, 5);
    expect(await eligible()).toBe(true);
    await fx.ownCard(b, cardId, 1);
    expect(await eligible()).toBe(false);
    await db.delete(userCards).where(eq(userCards.userId, b));
    await db.update(categories).set({ isHidden: true }).where(eq(categories.id, categoryId));
    expect(await eligible()).toBe(false);
    await db.update(categories).set({ isHidden: false }).where(eq(categories.id, categoryId));
    await seedWanted(fx, cardId, { startsAt: new Date("2090-01-01"), endsAt: new Date("2090-01-08") });
    expect(await eligible()).toBe(false);
  });
});
