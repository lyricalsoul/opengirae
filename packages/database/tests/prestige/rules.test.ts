import { test, expect, describe } from "bun:test";
import { pointsFor, prestigeFor, UPGRADES, upgradePrice } from "../../prestigeRules";

describe("prestige rules", () => {
  test("each point of prestige costs more than the last", () => {
    expect([0, 34_999, 35_000, 139_999, 140_000, 2_957_749, 3_500_000].map(prestigeFor)).toEqual([0, 0, 1, 1, 2, 9, 10]);
    for (const n of [1, 7, 24, 333]) {
      expect(prestigeFor(pointsFor(n))).toBe(n);
      expect(prestigeFor(pointsFor(n) - 1)).toBe(n - 1);
    }
  });

  test("a level costs its number times the first, and there is none after the last", () => {
    expect([0, 1, 2, 3].map(level => upgradePrice('drawLimit', level))).toEqual([4, 8, 12, undefined]);
    expect(Object.values(UPGRADES).every(u => u.levels.length === 3)).toBe(true);
  });
});
