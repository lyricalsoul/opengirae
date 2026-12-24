import { describe, expect, test } from "bun:test";
import { fitsRarity, pairUp, sameItems, settlesAtOnce, sideProblem, type ListingTerms, type RankedItem } from "../../tradeRules";

// the lower the weight, the rarer
const COMMON = 70, RARE = 25, LEGENDARY = 5;
const card = (cardId: number, count = 1, weight = COMMON): RankedItem => ({ cardId, entryId: null, count, weight });
const entry = (entryId: number, count = 1, weight = COMMON): RankedItem => ({ cardId: null, entryId, count, weight });

describe("one side of a trade", () => {
  test("holds 1 to 3 different items, 1 to 10 copies each", () => {
    expect(sideProblem([card(1, 10), card(2), entry(1)])).toBeNull();
    expect(sideProblem([])).toBe('empty');
    expect(sideProblem([card(1), card(2), card(3), card(4)])).toBe('too_many');
    for (const count of [0, 11, 1.5, -1]) expect(sideProblem([card(1, count)])).toBe('bad_count');
    expect(sideProblem([card(1), card(1)])).toBe('repeated');
  });

  test("a card and an album with the same id are different items", () => {
    expect(sameItems([card(7)], [entry(7)])).toBe(false);
    expect(sameItems([card(7), entry(7, 2)], [entry(7, 2), card(7)])).toBe(true);
    expect(sameItems([card(7, 2)], [card(7)])).toBe(false);
  });
});

describe("fitsRarity: one copy for each copy given, never rarer", () => {
  test.each([
    ['same rarity', [card(1, 1, RARE)], [card(2, 1, RARE)], true],
    ['lower', [card(1, 1, LEGENDARY)], [card(2)], true],
    ['rarer', [card(1)], [card(2, 1, RARE)], false],
    ['two for one', [card(1, 1, LEGENDARY)], [card(2, 2)], false],
    ['one for two', [card(1, 2)], [card(2)], false],
    ['two commons for one rare', [card(1, 2)], [card(2, 1, RARE)], false],
    ['legendary and common for two rares', [card(1, 1, LEGENDARY), card(2)], [card(3, 2, RARE)], false],
    ['legendary and rare for two rares', [card(1, 1, LEGENDARY), card(2, 1, RARE)], [card(3, 2, RARE)], true],
  ])('%s', (_, given, picked, fits) => {
    expect(fitsRarity(given, picked)).toBe(fits);
  });
});

describe("settlesAtOnce", () => {
  const troco: ListingTerms = { gives: null, options: [[card(1), card(2)], [card(3, 3)]], wishlist: [card(8), entry(8)] };

  test("exactly one option, or one wishlist item", () => {
    expect(settlesAtOnce(troco, [card(1), card(2)], [card(50), entry(51)])).toBe(true);
    expect(settlesAtOnce(troco, [card(3, 3)], [card(50, 3)])).toBe(true);
    expect(settlesAtOnce(troco, [entry(8)], [card(50)])).toBe(true);
  });

  test("anything else needs the owner", () => {
    expect(settlesAtOnce(troco, [card(1)], [card(50)])).toBe(false); // half of an option
    expect(settlesAtOnce(troco, [card(1), card(2), card(3, 3)], [card(50, 5)])).toBe(false); // two options
    expect(settlesAtOnce(troco, [card(8), entry(8)], [card(50, 2)])).toBe(false); // two wishlist items
    expect(settlesAtOnce(troco, [card(8, 2)], [card(50, 2)])).toBe(false); // two copies of one
    expect(settlesAtOnce(troco, [entry(3, 3)], [card(50, 3)])).toBe(false); // the album with the card's id
    expect(settlesAtOnce(troco, [card(8)], [card(50, 1, RARE)])).toBe(false);
  });

  test("a listing with its own items gives exactly those, whatever their rarity", () => {
    const fixed: ListingTerms = { gives: [card(9, 1, LEGENDARY)], options: [[card(1)]], wishlist: [] };
    expect(settlesAtOnce(fixed, [card(1)], [card(9, 1, LEGENDARY)])).toBe(true);
    expect(settlesAtOnce(fixed, [card(1)], [card(50)])).toBe(false);
  });
});

describe("pairUp: what the bot suggests", () => {
  test("the closest rarity wins, and never something rarer", () => {
    const rares = pairUp([[card(1)], [card(2, 1, RARE)]], [card(10, 1, RARE), card(11, 1, LEGENDARY)]);
    expect(rares).toMatchObject({ given: [card(2, 1, RARE)], picked: [card(10, 1, RARE)] });
    expect(pairUp([[card(1)]], [card(10, 1, RARE)])).toBeNull();
  });

  test("one item for each copy, and not the item being given", () => {
    const set = [card(1, 1, LEGENDARY), card(2)];
    expect(pairUp([set], [card(10)])).toBeNull();
    expect(pairUp([set], [card(10), card(2)])).toBeNull();
    const pair = pairUp([set], [card(10), card(11, 1, RARE)])!;
    expect(fitsRarity(pair.given, pair.picked)).toBe(true);
    expect(pairUp([[card(1, 4)]], [card(10), card(11), card(12), card(13)])).toBeNull();
  });
});
