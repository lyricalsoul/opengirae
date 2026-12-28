import { afterAll, describe, expect, test } from "bun:test";
import { TestFixtures, designId } from "@girae/tests";
import { eq } from "drizzle-orm";
import { db } from "../../index";
import { PrestigeDB } from "../../prestige";
import { userProfiles, users } from "../../schemas/users";
import { boughtItems } from "../../schemas/vanities";

describe("PrestigeDB.buyDesign", () => {
  const fx = new TestFixtures();
  afterAll(() => fx.cleanup());

  const player = async (prestige: number) => {
    const { id } = await fx.user({ displayName: "Test Design" });
    await db.update(users).set({ prestige }).where(eq(users.id, id));
    return id;
  };
  const state = async (id: number) => {
    const [user] = await db.select().from(users).where(eq(users.id, id));
    const [profile] = await db.select().from(userProfiles).where(eq(userProfiles.userId, id));
    const items = await db.select({ itemId: boughtItems.itemId, pricePaid: boughtItems.pricePaid }).from(boughtItems).where(eq(boughtItems.userId, id));
    return { prestige: user!.prestige, worn: profile!.equipedProfileId, items };
  };

  test("several clicks at once charge once and put it on", async () => {
    const [id, itemId] = [await player(10), await designId('letreiro_profile')];
    const results = await Promise.all(Array.from({ length: 5 }, () => PrestigeDB.buyDesign(id, itemId, 3)));
    expect(results.filter(r => r.ok)).toEqual([{ ok: true, prestige: 7, title: 'Letreiro' }]);
    expect(results.filter(r => !r.ok)).toEqual(Array(4).fill({ ok: false, reason: 'owned' }));
    expect(await state(id)).toEqual({ prestige: 7, worn: itemId, items: [{ itemId, pricePaid: null }] });
  });

  test("changes nothing when it costs more than they have, or isn't sold for prestige", async () => {
    const id = await player(2);
    expect(await PrestigeDB.buyDesign(id, await designId('frase_profile'), 3)).toEqual({ ok: false, reason: 'poor' });
    expect(await PrestigeDB.buyDesign(id, await designId('indice_profile'), 3)).toEqual({ ok: false, reason: 'not_found' });
    expect(await PrestigeDB.buyDesign(id, 2_000_000_000, 3)).toEqual({ ok: false, reason: 'not_found' });
    expect(await state(id)).toEqual({ prestige: 2, worn: null, items: [] });
  });

  test("charges nothing when the price isn't the one they saw", async () => {
    const id = await player(10);
    expect(await PrestigeDB.buyDesign(id, await designId('letreiro_profile'), 2)).toEqual({ ok: false, reason: 'changed' });
    expect(await state(id)).toEqual({ prestige: 10, worn: null, items: [] });
  });

  test("the shop lists them from the dearest", async () => {
    expect((await PrestigeDB.listDesigns()).filter(d => d.theme).map(d => [d.title, d.prestigePrice])).toEqual([['Edgy', 5], ['Estrada', 5], ['Ausente', 4], ['Letreiro', 3], ['Frase', 3]]);
  });
});
