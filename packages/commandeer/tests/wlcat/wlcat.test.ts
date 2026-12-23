import { test, expect, describe, beforeAll, afterAll } from "bun:test";
import { mockTelegram, fakeCtx, lastReply, TestFixtures } from "@girae/tests";
import { db } from "@girae/database/index";
import { wishlist } from "@girae/database/schemas/cards";
import { eq } from "drizzle-orm";
import { CardsDB } from "@girae/database/cards";
import type { CommandArgumentSpec } from "@girae/common/commands";
import { resolveCommandArguments } from "../../services/commandArguments";
import WlcatCommand from "../../commands/cards/wlcat";

const { sentMessages } = mockTelegram();

describe("/wlcat toggles a whole subcategory on the wishlist", () => {
  const fx = new TestFixtures();
  let userId: number;
  let subcategoryId: number;
  let alreadyOnListCardId: number, notOnListCardId: number;
  const authorId = 'test-wlcat-author';

  beforeAll(async () => {
    await import("@girae/answerer/index");

    userId = (await fx.user({ displayName: "Test Wlcat", platform: "telegram", platformId: authorId })).id;
    const categoryId = (await fx.category({ name: "Test Wlcat Category" })).id;
    subcategoryId = (await fx.subcategory({ categoryId, name: "Test Wlcat Subcategory" })).id;

    alreadyOnListCardId = (await fx.card({ name: "Wlcat Already Listed", subcategoryId })).id;
    notOnListCardId = (await fx.card({ name: "Wlcat Not Listed", subcategoryId })).id;

    await CardsDB.addToWishlist(userId, alreadyOnListCardId);
    await CardsDB.addSubcategoryAlias(subcategoryId, 'wlcattestalias');

    // safety net: must run before fx.cleanup() deletes the cards - registered last so
    // it runs first in LIFO cleanup order.
    fx.onCleanup(async () => { await db.delete(wishlist).where(eq(wishlist.userId, userId)); });
  });

  afterAll(() => fx.cleanup());

  function ctx(args: string[] = [String(subcategoryId)]) {
    return fakeCtx({ name: "wlcat", args, authorId, platform: "telegram" });
  }

  test("adds cards missing from the wishlist and leaves already-listed ones alone", async () => {
    const subcategory = (await CardsDB.getSubcategory(subcategoryId))!;
    await WlcatCommand.execute(ctx(), { subcategory });

    expect(await CardsDB.isOnWishlist(userId, alreadyOnListCardId)).toBe(true);
    expect(await CardsDB.isOnWishlist(userId, notOnListCardId)).toBe(true);
  });

  test("running it again when everything is already listed removes the whole subcategory instead", async () => {
    const subcategory = (await CardsDB.getSubcategory(subcategoryId))!;
    await WlcatCommand.execute(ctx(), { subcategory });

    expect(await CardsDB.isOnWishlist(userId, alreadyOnListCardId)).toBe(false);
    expect(await CardsDB.isOnWishlist(userId, notOnListCardId)).toBe(false);
  });

  // exercises the real dispatch path (resolveCommandArguments -> execute), not a hand-built arg,
  // to prove /wlcat resolves subcategory aliases the same way /clc does.
  test("resolves the subcategory by alias through the real argument-parsing pipeline", async () => {
    await CardsDB.removeFromWishlist(userId, notOnListCardId);

    const specs = (WlcatCommand as any).commandArguments['execute'] as CommandArgumentSpec[];
    const resolved = await resolveCommandArguments(specs, ctx(['wlcattestalias']), WlcatCommand.info.usage);
    expect(resolved).not.toBeNull();

    await WlcatCommand.execute(ctx(['wlcattestalias']), resolved as any);

    expect(await CardsDB.isOnWishlist(userId, notOnListCardId)).toBe(true);
  });

  test("a big collection is summed up instead of listed whole", async () => {
    const bigId = (await fx.subcategory({ categoryId: (await fx.category({ name: "Test Wlcat Big Category" })).id, name: "Test Wlcat Big" })).id;
    for (let i = 0; i < 25; i++) await fx.card({ name: `Wlcat Big ${i}`, subcategoryId: bigId });
    fx.onCleanup(async () => { await db.delete(wishlist).where(eq(wishlist.userId, userId)); });

    await WlcatCommand.execute(ctx([String(bigId)]), { subcategory: (await CardsDB.getSubcategory(bigId))! });

    expect((await CardsDB.getWishlist(userId, { limit: 100 })).rows.filter(r => r.name.startsWith("Wlcat Big"))).toHaveLength(25);
    expect(JSON.stringify(await lastReply(sentMessages))).toContain("e mais 5");
  });
});
