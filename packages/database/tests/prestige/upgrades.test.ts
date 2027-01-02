import { test, expect, describe, beforeEach, afterEach } from "bun:test";
import { TestFixtures } from "@girae/tests";
import { eq } from "drizzle-orm";
import { db } from "../../index";
import { DRAWS_PER_HOUR } from "../../constants";
import { GachaLogic, type CardForDraw } from "../../gacha";
import { users } from "../../schemas/users";
import { UsersDB } from "../../users";

const none = { legendaryLevel: 0, rareLevel: 0, boostLevel: 0, boostedSubcategoryId: null };
// the tolerance is 0.0063: at 40k that was under 3 standard deviations, and failed about 1 run in 100. at 160k it is over 5
const TRIALS = 160_000;
const share = (hit: () => boolean) => { let n = 0; for (let i = 0; i < TRIALS; i++) if (hit()) n++; return n / TRIALS; };

describe("what the prestige upgrades change", () => {
  let fx: TestFixtures;
  beforeEach(() => { fx = new TestFixtures(); });
  afterEach(() => fx.cleanup());

  const card = (id: number, rank: number, rarityWeight: number): CardForDraw => ({ id, name: `${id}`, rank, rarityWeight, rarityModifier: 100, rarityName: "Comum", rarityEmoji: '', imageUrl: null });
  const pool = [card(1, 0, 100), card(2, 1, 25), card(3, 2, 5)];
  const chance = (id: number, upgrades: Partial<typeof none>) => share(() => GachaLogic.selectCard(pool, 100, { ...none, ...upgrades })!.id === id);

  test("rarity levels make only their own rarity heavier", () => {
    expect(chance(3, { legendaryLevel: 3 })).toBeCloseTo(7.25 / 132.25, 1.9);
    expect(chance(2, { rareLevel: 3 })).toBeCloseTo(32.5 / 137.5, 1.9);
    expect(chance(3, { rareLevel: 3 })).toBeCloseTo(5 / 137.5, 1.9);
  });

  test("the chosen collection comes up more often, and only that one", () => {
    const subs = Array.from({ length: 20 }, (_, i) => ({ id: i + 1, name: `${i}`, rarityModifier: 100 }));
    const comesUp = (id: number, boostLevel: number) => share(() => GachaLogic.selectSubcategories(subs, 1, 100, { ...none, boostLevel, boostedSubcategoryId: 7 })[0]!.id === id);
    expect(comesUp(7, 1)).toBeCloseTo(3 / 22, 1.9);
    expect(comesUp(7, 3)).toBeCloseTo(8 / 27, 1.9);
    expect(comesUp(8, 3)).toBeCloseTo(1 / 27, 1.9);
    expect(comesUp(7, 0)).toBeCloseTo(1 / 20, 1.9);
  });

  test("each account gets its own number of draws an hour", async () => {
    const make = async (drawRateLevel: number, usedDraws: number) => {
      const { id } = await fx.user({ displayName: "Test Rate" });
      await db.update(users).set({ drawRateLevel, usedDraws }).where(eq(users.id, id));
      return id;
    };
    const ids = [await make(0, 20), await make(1, 20), await make(3, 20), await make(3, 4)];
    await UsersDB.decrementUsedDraws(DRAWS_PER_HOUR);
    const left = await Promise.all(ids.map(async id => (await UsersDB.getUserById(id))!.usedDraws));
    expect(left).toEqual([18, 17, 15, 0]);
  });
});
