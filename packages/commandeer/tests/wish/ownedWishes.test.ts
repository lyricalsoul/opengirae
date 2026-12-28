import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { TestFixtures } from "@girae/tests";
import { CardsDB } from "@girae/database/cards";
import { DiscotecaDB } from "@girae/database/discoteca";
import { db } from "@girae/database/index";
import { userCards, wishlist } from "@girae/database/schemas/cards";
import { discotecaWishlist, userDiscoteca } from "@girae/database/schemas/discoteca";
import { eq } from "drizzle-orm";
import { cardWishes, discotecaWishes, wishlistPage } from "../../services/wishlist";

describe("what someone already has on their wishlist", () => {
  const fx = new TestFixtures();
  const [mine, other] = ["test-owned-wishes", "test-owned-wishes-other"];
  let userId: number, otherId: number, got: number, missing: number, album: number;

  const page = (arg: string, who = mine, kind = cardWishes) => wishlistPage(kind, arg, 0, who, "telegram").then(p => p!);
  const args = (p: { extraRows: { arg: string }[][] }) => p.extraRows.flat().map(b => b.arg);

  beforeAll(async () => {
    userId = (await fx.user({ displayName: "Test Owned", platform: "telegram", platformId: mine })).id;
    otherId = (await fx.user({ displayName: "Test Owned Other", platform: "telegram", platformId: other })).id;
    [got, missing] = [(await fx.card({ name: "Wish Got" })).id, (await fx.card({ name: "Wish Missing" })).id];
    album = (await fx.discotecaEntry({ name: "Wish Album" })).id;
    // the other one has the missing card, which can't count as the owner's
    await db.insert(userCards).values([{ userId, cardId: got, count: 1 }, { userId: otherId, cardId: missing, count: 1 }]);
    await db.insert(userDiscoteca).values({ userId, entryId: album, count: 1 });
    await CardsDB.addToWishlist(userId, [got, missing]);
    await DiscotecaDB.addToWishlist(userId, album);
    fx.onCleanup(async () => {
      for (const id of [userId, otherId]) await db.delete(userCards).where(eq(userCards.userId, id));
      await db.delete(wishlist).where(eq(wishlist.userId, userId));
      await db.delete(discotecaWishlist).where(eq(discotecaWishlist.userId, userId));
      await db.delete(userDiscoteca).where(eq(userDiscoteca.userId, userId));
    });
  });
  afterAll(() => fx.cleanup());

  test("a button shows only those, with the command that removes them", async () => {
    expect(args(await page(String(userId)))).toContain(`${userId}:owned`);
    const owned = await page(`${userId}:owned`);
    expect(owned.content).toContain("Wish Got");
    expect(owned.content).not.toContain("Wish Missing");
    expect(owned.content).toContain(`\`/wish ${got}\``);
    expect(args(owned)).toEqual([String(userId)]);
  });

  test("the discoteca has it too", async () => {
    expect((await page(`${userId}:owned`, mine, discotecaWishes)).content).toContain(`\`/wishdisco ${album}\``);
  });

  test("only the owner gets it, even by pressing the button on their message", async () => {
    expect(args(await page(String(userId), other))).not.toContain(`${userId}:owned`);
    expect((await page(`${userId}:owned`, other)).content).toContain("Wish Missing");
  });

  test("the button goes away with the last one", async () => {
    await CardsDB.removeFromWishlist(userId, got);
    expect((await page(`${userId}:owned`)).content).not.toContain("/wish ");
    expect(args(await page(String(userId)))).not.toContain(`${userId}:owned`);
  });
});
