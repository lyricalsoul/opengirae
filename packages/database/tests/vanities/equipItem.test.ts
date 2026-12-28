import { test, expect, describe, beforeAll, afterAll } from "bun:test";
import { TestFixtures, designId } from "@girae/tests";
import { db } from "../../index";
import { userProfiles } from "../../schemas/users";
import { boughtItems } from "../../schemas/vanities";
import { eq } from "drizzle-orm";
import { VanitiesDB } from "../../vanities";

describe("VanitiesDB.equipItem", () => {
  const fx = new TestFixtures();
  let userId: number;
  let itemId: number;

  beforeAll(async () => {
    userId = (await fx.user({ displayName: "Test Equip" })).id;
    itemId = (await fx.storeItem({ title: `Test Equip Item ${Date.now()}`, type: 'background', price: 0 })).id;
  });

  afterAll(() => fx.cleanup());

  test("fails with not_owned if the user hasn't bought the item", async () => {
    const result = await VanitiesDB.equipItem(userId, 'background', itemId);
    expect(result).toEqual({ ok: false, reason: 'not_owned' });
  });

  test("equips the item once owned", async () => {
    await db.insert(boughtItems).values({ userId, itemId });

    const result = await VanitiesDB.equipItem(userId, 'background', itemId);
    expect(result.ok).toBe(true);

    const [profile] = await db.select().from(userProfiles).where(eq(userProfiles.userId, userId));
    expect(profile!.equipedBackgroundId).toBe(itemId);
  });

  test("refuses to equip a sticker as a background", async () => {
    const stickerId = (await fx.storeItem({ title: `Test Equip Sticker ${Date.now()}`, type: 'sticker', price: 0 })).id;
    await db.insert(boughtItems).values({ userId, itemId: stickerId });

    expect(await VanitiesDB.equipItem(userId, 'background', stickerId)).toEqual({ ok: false, reason: 'not_found' });
    const [profile] = await db.select().from(userProfiles).where(eq(userProfiles.userId, userId));
    expect(profile!.equipedBackgroundId).not.toBe(stickerId);
  });

  test("wears a design and goes back to the default", async () => {
    const id = await designId('ficha_profile');
    const worn = async () => (await db.select().from(userProfiles).where(eq(userProfiles.userId, userId)))[0]!.equipedProfileId;
    expect(await VanitiesDB.equipItem(userId, 'profile', id)).toEqual({ ok: false, reason: 'not_owned' });
    await db.insert(boughtItems).values({ userId, itemId: id });

    expect((await VanitiesDB.equipItem(userId, 'profile', id)).ok).toBe(true);
    expect(await worn()).toBe(id);
    expect((await VanitiesDB.listOwnedDesigns(userId)).map(d => d.id)).toEqual([id]);

    await VanitiesDB.unequipDesign(userId);
    expect(await worn()).toBeNull();
  });

  test("can't wear what is being refunded at the same moment", async () => {
    const { id } = await fx.storeItem({ title: `Test Equip Refund ${Date.now()}`, type: 'profile', price: 0 });
    await db.insert(boughtItems).values({ userId, itemId: id });
    let equipping: ReturnType<typeof VanitiesDB.equipItem>;
    await db.transaction(async (tx) => {
      await tx.delete(boughtItems).where(eq(boughtItems.itemId, id));
      equipping = VanitiesDB.equipItem(userId, 'profile', id);
      await Bun.sleep(300);
    });
    expect(await equipping!).toEqual({ ok: false, reason: 'not_owned' });
    expect((await db.select().from(userProfiles).where(eq(userProfiles.userId, userId)))[0]!.equipedProfileId).toBeNull();
  });
});
