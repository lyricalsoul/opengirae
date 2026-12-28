import { test, expect, describe, beforeAll, afterAll } from "bun:test";
import { TestFixtures } from "@girae/tests";
import { db } from "@girae/database/index";
import { userCards, wishlist } from "@girae/database/schemas/cards";
import { inArray } from "drizzle-orm";
import { DiscotecaDB } from "@girae/database/discoteca";
import { discotecaWishlist, userDiscoteca } from "@girae/database/schemas/discoteca";
import { CardsDB } from "@girae/database/cards";
import { UsersDB } from "@girae/database/users";
import { repliesIn } from "@girae/common/replies";
import { renderPage } from "../../commands/cards/compare";

describe("/compare pages through both sides", () => {
  const fx = new TestFixtures();
  const viewerPlatformId = "test-compare-viewer";
  let viewerId: number, targetId: number;
  const iHave: number[] = [];
  let theyHave: number;

  const page = (n: number) => renderPage(String(targetId), n, viewerPlatformId, "telegram", repliesIn("pt"));

  beforeAll(async () => {
    viewerId = (await fx.user({ displayName: "Test Compare Viewer", platform: "telegram", platformId: viewerPlatformId })).id;
    targetId = (await fx.user({ displayName: "Test Compare Target", platform: "telegram", platformId: "test-compare-target" })).id;

    for (let i = 0; i < 12; i++) iHave.push((await fx.card({ name: `Compare Mine ${i}` })).id);
    theyHave = (await fx.card({ name: "Compare Theirs" })).id;

    await db.insert(userCards).values([
      ...iHave.map(cardId => ({ userId: viewerId, cardId, count: 1, tradable: true })),
      { userId: targetId, cardId: theyHave, count: 1, tradable: true },
    ]);
    await CardsDB.addToWishlist(targetId, iHave);
    await CardsDB.addToWishlist(viewerId, theyHave);

    fx.onCleanup(async () => {
      await db.delete(wishlist).where(inArray(wishlist.userId, [viewerId, targetId]));
      await db.delete(userCards).where(inArray(userCards.userId, [viewerId, targetId]));
    });
  });

  afterAll(() => fx.cleanup());

  test("the first page shows ten cards of the long side and all of the short one", async () => {
    const first = (await page(0))!;
    expect(first.content.match(/Compare Mine/g)).toHaveLength(10);
    expect(first.content).toContain("Compare Theirs");
    expect(first.content).toContain("`12`");
    expect(first.totalPages).toBe(2);
    expect(first.hasNext).toBe(true);
  });

  test("the last page shows the rest and leaves out the side that ran out", async () => {
    const last = (await page(1))!;
    expect(last.content.match(/Compare Mine/g)).toHaveLength(2);
    expect(last.content).not.toContain("Compare Theirs");
    expect(last.hasNext).toBe(false);
  });

  test("albums and singles come after the cards, only the ones up for trade", async () => {
    const [album, kept, theirs] = [await fx.discotecaEntry({ name: "Compare Album", type: "album" }), await fx.discotecaEntry({ name: "Compare Kept" }), await fx.discotecaEntry({ name: "Compare Single", type: "single" })];
    fx.onCleanup(async () => {
      await db.delete(discotecaWishlist).where(inArray(discotecaWishlist.userId, [viewerId, targetId]));
      await db.delete(userDiscoteca).where(inArray(userDiscoteca.userId, [viewerId, targetId]));
    });
    await db.insert(userDiscoteca).values([
      { userId: viewerId, entryId: album.id, count: 2, tradable: true }, { userId: viewerId, entryId: kept.id, count: 1, tradable: false },
      { userId: targetId, entryId: theirs.id, count: 1, tradable: true },
    ]);
    await DiscotecaDB.addToWishlist(targetId, [album.id, kept.id]);
    await DiscotecaDB.addToWishlist(viewerId, theirs.id);

    const [first, last] = [(await page(0))!.content, (await page(1))!.content];
    expect(first).toContain("`13`");
    expect(first).toContain("Compare Single");
    expect(first).not.toContain("Compare Album");
    expect(last).toMatch(/Compare Mine[^]*Compare Album.*`2x`/);
    expect(first + last).not.toContain("Compare Kept");
  });

  test("turning on private mode hides what they have on every page, even mid-browse", async () => {
    await UsersDB.setPrivacyMode(targetId, true);
    const first = (await page(0))!;
    expect(first.content).not.toContain("Compare Theirs");
    expect(first.content).not.toContain("Compare Single");
    expect(first.content).toContain("modo privado");
    await UsersDB.setPrivacyMode(targetId, false);
  });
});
