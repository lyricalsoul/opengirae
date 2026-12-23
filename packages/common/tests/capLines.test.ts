import { test, expect } from "bun:test";
import { capLines } from "../utilities/capLines";

test("a short list is shown whole", () => {
  expect(capLines(["a", "b"], 2)).toBe("a\nb");
});

test("a long list is cut and says how many are left", () => {
  expect(capLines(["a", "b", "c"], 1)).toBe("a\n…e mais 2");
});
