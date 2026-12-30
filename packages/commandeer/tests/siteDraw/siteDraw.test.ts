import { test, expect, describe, beforeAll, beforeEach, afterAll } from "bun:test";
import { sentMessages, bootstrapCommandeerWorkers, TestFixtures } from "@girae/tests";
import { DBOS } from "@girae/common/dbos";
import { db } from "@girae/database/index";
import { users } from "@girae/database/schemas/users";
import { categories, userCards } from "@girae/database/schemas/cards";
import { CardsDB } from "@girae/database/cards";
import { DiscotecaDB } from "@girae/database/discoteca";
import { and, eq } from "drizzle-orm";
import { rawClient } from "@girae/common/queue";
import { askCommandeer, type OpenDraw, type DrawnOne, type DrawnMany } from "@girae/common/queue/site";
import { answerSite } from "../../services/gacha/siteDraw";

describe("draws made on the site (real queue, worker and workflow)", () => {
  const fx = new TestFixtures();
  let userId: number, otherId: number, categoryId: number, hiddenId: number, subs: number[], cards: number[];

  beforeAll(async () => {
    await bootstrapCommandeerWorkers();
    userId = (await fx.user({ displayName: "Test Site Draw", platform: "web" })).id;
    otherId = (await fx.user({ displayName: "Test Site Other", platform: "web" })).id;
    categoryId = (await fx.category({ name: "Test Site Category" })).id;
    hiddenId = (await fx.category({ name: "Test Site Hidden" })).id;
    await db.update(categories).set({ subcategoriesOnDraw: 2 }).where(eq(categories.id, categoryId));
    await db.update(categories).set({ isHidden: true }).where(eq(categories.id, hiddenId));
    subs = [];
    cards = [];
    for (const n of [1, 2]) {
      const sub = await fx.subcategory({ categoryId, name: `Test Site Sub ${n}` });
      subs.push(sub.id);
      cards.push((await fx.card({ name: `Test Site Card ${n}`, subcategoryId: sub.id })).id);
    }
    const hidden = await fx.subcategory({ categoryId: hiddenId, name: "Test Site Hidden Sub" });
    await fx.card({ name: "Test Site Hidden Card", subcategoryId: hidden.id });
  });

  const lock = (id: number) => `girar:active:web:${id}:site`;
  beforeEach(async () => {
    await rawClient.del([lock(userId), lock(otherId)]);
    await db.delete(userCards).where(eq(userCards.userId, userId));
    await db.update(users).set({ usedDraws: 0, maxDraws: 5 }).where(eq(users.id, userId));
  });
  afterAll(async () => {
    await rawClient.del([lock(userId), lock(otherId)]);
    await fx.cleanup();
  });

  const spent = () => db.select({ n: users.usedDraws }).from(users).where(eq(users.id, userId)).then(r => r[0]!.n);
  const owned = (cardId: number) => db.select({ n: userCards.count }).from(userCards).where(and(eq(userCards.userId, userId), eq(userCards.cardId, cardId))).then(r => r[0]?.n ?? 0);
  const start = () => askCommandeer({ do: "start", userId, categoryId }) as Promise<OpenDraw>;
  const choose = (drawId: string, collectionId: number, who = userId) => askCommandeer({ do: "choose", userId: who, drawId, collectionId });

  test("one draw from start to card, and a player with no chat is sent nothing", async () => {
    const before = sentMessages.length;
    const open = await start();
    expect(open).toMatchObject({ state: "open", categoryId, missed: false });
    expect(open.options.map(o => o.id).sort()).toEqual([...subs].sort());
    expect(open.until).toBeGreaterThan(Date.now() + 14 * 60_000);
    expect(await spent()).toBe(1);

    const got = await choose(open.drawId, subs[0]!) as DrawnOne;
    // the only card of the collection, so it's complete too
    expect(got).toMatchObject({ state: "drawn", card: { id: cards[0], count: 1, collection: "Test Site Sub 1" }, from: { id: subs[0] }, completed: [{ name: "Test Site Sub 1" }] });
    expect(await owned(cards[0]!)).toBe(1);
    await Bun.sleep(300);
    expect(sentMessages.length).toBe(before);
    expect(await askCommandeer({ do: "current", userId })).toEqual({ state: "none" });
  });

  test("a refresh, another category or two clicks at once get the same draw, paid for once", async () => {
    const [a, b] = await Promise.all([start(), start()]);
    expect(b.drawId).toBe(a.drawId);
    expect(await start()).toEqual(a);
    expect(await askCommandeer({ do: "current", userId })).toEqual(a);
    expect(await askCommandeer({ do: "start", userId, categoryId: -1 })).toEqual(a);
    expect(await spent()).toBe(1);

    const both = await Promise.all([choose(a.drawId, subs[0]!), choose(a.drawId, subs[1]!)]) as DrawnOne[];
    expect(both[1]).toEqual(both[0]!);
    expect(await choose(a.drawId, subs[1]!)).toEqual(both[0]!);
    expect(await owned(cards[0]!) + await owned(cards[1]!)).toBe(1);
    expect(await spent()).toBe(1);
  });

  test("nobody answers someone else's draw, or picks what wasn't offered", async () => {
    const open = await start();
    expect(await choose(open.drawId, subs[0]!, otherId)).toEqual({ state: "expired" });
    expect(await choose(open.drawId, 999_999_999)).toEqual({ state: "failed" });
    expect(await choose(`web:${userId}:made-up`, subs[0]!)).toEqual({ state: "expired" });
    expect(await choose(open.drawId, subs[0]!)).toMatchObject({ state: "drawn" });
  });

  test("a hidden category and a category that doesn't exist cost nothing", async () => {
    for (const id of [hiddenId, 999_999_999]) expect(await askCommandeer({ do: "start", userId, categoryId: id })).toEqual({ state: "unavailable" });
    expect(await spent()).toBe(0);
  });

  test("an event that ended says so for free, and one that didn't start isn't given away", async () => {
    const hour = 3_600_000, at = (h: number) => new Date(Date.now() + h * hour);
    const ask = async () => [await askCommandeer({ do: "start", userId, categoryId }), await askCommandeer({ do: "many", userId, quantity: 2, where: { categoryId } })];
    try {
      await db.update(categories).set({ eventStartsAt: at(-2), eventEndsAt: at(-1) }).where(eq(categories.id, categoryId));
      for (const answer of await ask()) expect(answer).toMatchObject({ state: "over", name: "Test Site Category" });
      await db.update(categories).set({ eventStartsAt: at(1), eventEndsAt: at(2) }).where(eq(categories.id, categoryId));
      for (const answer of await ask()) expect(answer).toEqual({ state: "unavailable" });
      expect(await spent()).toBe(0);
    } finally {
      await db.update(categories).set({ eventStartsAt: null, eventEndsAt: null }).where(eq(categories.id, categoryId));
    }
  });

  test("no draws left", async () => {
    await db.update(users).set({ usedDraws: 5 }).where(eq(users.id, userId));
    expect(await start() as unknown).toEqual({ state: "spent" });
    expect(await askCommandeer({ do: "many", userId, quantity: 3, where: "any" })).toEqual({ state: "spent" });
    expect(await spent()).toBe(5);
  });

  test("a draw cancelled by a deploy is over, and doesn't block the next one", async () => {
    const open = await start();
    await DBOS.cancelWorkflows([open.drawId]);
    expect(await choose(open.drawId, subs[0]!)).toEqual({ state: "expired" });
    const next = await start();
    expect(next.state).toBe("open");
    expect(next.drawId).not.toBe(open.drawId);
    await choose(next.drawId, subs[0]!);
  });

  test("a request the page already gave up on doesn't spend anything", async () => {
    expect(await answerSite({ do: "start", userId, categoryId }, Date.now() - 60_000)).toEqual({ state: "failed" });
    expect(await answerSite({ do: "many", userId, quantity: 5, where: { categoryId } }, Date.now() - 60_000)).toEqual({ state: "failed" });
    expect(await spent()).toBe(0);
  });

  test("many at once: never more than there are, and says which are new", async () => {
    await fx.ownCard(userId, cards[0]!, 1);
    const got = await askCommandeer({ do: "many", userId, quantity: 500, where: { categoryId } }) as DrawnMany;
    expect(got).toMatchObject({ state: "many", used: 5 });
    expect(got.cards.reduce((sum, c) => sum + c.count, 0)).toBe(5);
    for (const c of got.cards) expect(c.isNew).toBe(c.id !== cards[0]);
    expect(await spent()).toBe(5);
  });

  test("many in the favorites needs one, and goes to it", async () => {
    expect(await askCommandeer({ do: "many", userId, quantity: 2, where: "favorites" })).toEqual({ state: "noFavorites" });
    await CardsDB.addToGoals(userId, subs[1]!);
    fx.onCleanup(async () => { await CardsDB.removeFromGoals(userId, subs[1]!); });
    const got = await askCommandeer({ do: "many", userId, quantity: 2, where: "favorites" }) as DrawnMany;
    expect(got.cards).toMatchObject([{ id: cards[1], count: 2 }]);
  });

  test("the Discoteca offers genres and gives an album or a single", async () => {
    const album = await fx.discotecaSubcategory({ name: "Test Site Genre", isAlbum: true });
    const entry = await fx.discotecaEntry({ type: "album" });
    await DiscotecaDB.setEntryGenres(entry.id, [album.id]);
    const open = await askCommandeer({ do: "start", userId, categoryId: -1 }) as OpenDraw;
    expect(open.state).toBe("open");
    const got = await choose(open.drawId, open.options[0]!.id) as DrawnOne;
    expect(got.state).toBe("drawn");
    expect(got.card.entryType).toBe(open.options[0]!.entryType!);
  });
});
