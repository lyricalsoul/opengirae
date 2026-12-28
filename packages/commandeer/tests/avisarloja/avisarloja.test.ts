import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { bootstrapCommandeerWorkers, fakeCtx, seedStorefront, sentMessages, TestFixtures, waitFor } from "@girae/tests";
import { CardsDB } from "@girae/database/cards";
import { DiscotecaDB } from "@girae/database/discoteca";
import { db } from "@girae/database/index";
import { wishlist } from "@girae/database/schemas/cards";
import { discotecaWishlist } from "@girae/database/schemas/discoteca";
import { users } from "@girae/database/schemas/users";
import { StorefrontDB } from "@girae/database/storefront";
import { UsersDB } from "@girae/database/users";
import { eq } from "drizzle-orm";
import AvisarLojaCommand from "../../commands/cards/avisarloja";
import { sendWishesOnSale } from "../../services/cards/storeAlert";

describe("the alert for a wish in the store", () => {
  const fx = new TestFixtures();
  const platformId = `test-store-alert-${Bun.randomUUIDv7()}`;
  let userId: number, sale: Awaited<ReturnType<typeof seedStorefront>>;

  const isOn = async () => (await UsersDB.getUserById(userId))!.notifyWishInStore;
  const mine = async () => (await StorefrontDB.getWishers()).filter(w => w.userId === userId);

  beforeAll(async () => {
    await bootstrapCommandeerWorkers();
    userId = (await fx.user({ displayName: "Test Store Alert", platform: "telegram", platformId })).id;
    sale = await seedStorefront(fx);
    fx.onCleanup(async () => {
      await db.delete(wishlist).where(eq(wishlist.userId, userId));
      await db.delete(discotecaWishlist).where(eq(discotecaWishlist.userId, userId));
    });
  });
  beforeEach(async () => {
    sentMessages.length = 0;
    await db.update(users).set({ notifyWishInStore: false, isBanned: false }).where(eq(users.id, userId));
  });
  afterAll(() => fx.cleanup());

  test("is off until the player asks, and the command and the button switch it", async () => {
    const run = () => AvisarLojaCommand.execute(fakeCtx({ name: "avisarloja", authorId: platformId, platform: "telegram" }));
    expect(await isOn()).toBe(false);
    await run();
    expect(await isOn()).toBe(true);
    await run();
    expect(await isOn()).toBe(false);
    for (const turn of ["on", "on", "off"]) {
      await AvisarLojaCommand.setAlert(turn, platformId, "telegram");
      expect(await isOn()).toBe(turn === "on");
    }
  });

  test("finds only who asked, isn't banned and wants something on sale", async () => {
    const elsewhere = (await fx.card({ name: "Test Not On Sale" })).id;
    await UsersDB.setNotifyWishInStore(userId, true);
    await CardsDB.addToWishlist(userId, elsewhere);
    expect(await mine()).toEqual([]);

    await CardsDB.addToWishlist(userId, sale.cardIds[1]!);
    await DiscotecaDB.addToWishlist(userId, sale.entryIds[0]!);
    expect(await mine()).toEqual([{ userId, cardIds: [sale.cardIds[1]!], entryIds: [sale.entryIds[0]!] }]);

    await db.update(users).set({ isBanned: true }).where(eq(users.id, userId));
    expect(await mine()).toEqual([]);
    await db.update(users).set({ isBanned: false, notifyWishInStore: false }).where(eq(users.id, userId));
    expect(await mine()).toEqual([]);
  });

  test("the DM lists them, opens the store and can be turned off", async () => {
    await UsersDB.setNotifyWishInStore(userId, true);
    await sendWishesOnSale(false);
    const dm = await waitFor(() => sentMessages.find(m => String(m.chatId) === platformId), { label: "store DM" });
    expect(String(dm.text)).toContain(String(sale.cardIds[1]));
    expect(String(dm.text)).toContain(String(sale.entryIds[0]));
    expect(JSON.stringify(dm)).toContain("/store");
    expect(JSON.stringify(dm)).toContain("qv:store-alert:off");
  });

  test("the store refresh sends it", async () => {
    expect(await Bun.file(new URL("../../cron.ts", import.meta.url)).text()).toContain("sendWishesOnSale(");
  });
});
