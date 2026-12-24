import { test, expect } from "bun:test";
import { categoryButtonRows } from "../../services/categoryButtons";

test.each([[0, []], [2, [2]], [5, [5]], [6, [3, 3]], [7, [4, 3]], [8, [4, 4]], [9, [5, 4]], [11, [4, 4, 3]]])("%i categories fill even rows", (count, rows) => {
  const items = Array.from({ length: count }, (_, i) => ({ categoryId: i + 1, categoryEmoji: '🎸' }));
  expect(categoryButtonRows(items, undefined, String).map(r => r.length)).toEqual(rows);
});
