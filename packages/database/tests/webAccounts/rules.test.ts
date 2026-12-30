import { describe, expect, test } from "bun:test";
import { cleanWebName, emailStem, MAX_WEB_NAME, normalizeEmail, riskOf, stemSays } from "../../webAccountRules";

describe("normalizeEmail", () => {
  test.each([
    ["bia@exemplo.com", "bia@exemplo.com"], ["  BIA@Exemplo.COM ", "bia@exemplo.com"], ["a.b+c_d-e%f@sub.dominio.com.br", "a.b+c_d-e%f@sub.dominio.com.br"],
    ["ｂｉａ@exemplo.com", "bia@exemplo.com"],
  ])("%p", (given, kept) => expect(normalizeEmail(given)).toBe(kept));

  test.each([
    "", "bia", "bia@", "@exemplo.com", "bia@exemplo", "bia@@exemplo.com", "a@b@exemplo.com", ".bia@exemplo.com", "bia.@exemplo.com", "b..ia@exemplo.com",
    "bia@-exemplo.com", "bia@exemplo-.com", "bia@exemplo.c", "bia@127.0.0.1", "bia@[127.0.0.1]", "bia@localhost", "bia @exemplo.com", "b\u0430@exemplo.com",
    // a header or another address slipped in
    "bia@exemplo.com\r\nBcc: outra@exemplo.com", "bia@exemplo.com\nX: y", "bia@exemplo.com,outra@exemplo.com", "Bia <bia@exemplo.com>", "\"bia\"@exemplo.com", "bia@exemplo.com\0",
    `${"a".repeat(65)}@exemplo.com`, `bia@${"a".repeat(250)}.com`,
  ])("refuses %p", (given) => expect(normalizeEmail(given)).toBeNull());
});

describe("emailStem", () => {
  test("sees through numbers, dots and tags", () => {
    expect(new Set(["giro01@x.com", "giro.02@x.com", "gi_ro3@x.com", "giro+mais@x.com"].map(emailStem))).toEqual(new Set(["giro@x.com"]));
  });
  test("doesn't join different people or places", () => {
    expect(emailStem("bia@x.com")).not.toBe(emailStem("bia@y.com"));
    expect(emailStem("bia@x.com")).not.toBe(emailStem("leo@x.com"));
  });
  test("says nothing when only numbers were there", () => {
    expect(stemSays(emailStem("12345@x.com"))).toBe(false);
    expect(stemSays(emailStem("giro01@x.com"))).toBe(true);
  });
});

describe("cleanWebName", () => {
  test.each([
    ["Bia", "Bia"], ["  Bia   Maria ", "Bia Maria"], ["José", "José"], ["Jose\u0301", "José"], ["山田", "山田"], ["🦆", "🦆"], ["👩‍🚀 Bia", "👩‍🚀 Bia"], ["<b>Bia</b>", "<b>Bia</b>"], ["x".repeat(MAX_WEB_NAME), "x".repeat(MAX_WEB_NAME)],
    // reversed, invisible and multi-line text
    ["Bia\u202Eadmin", "Bia admin"], ["B\u200Bia", "B ia"], ["Bia\nGiraê: você ganhou", "Bia Giraê: você ganhou"], ["Bia\u0000", "Bia"],
  ])("%p", (given, kept) => expect(cleanWebName(given)).toBe(kept));

  test.each(["", "   ", "\u200B\u200B", "\u3164", "\u202E", "...", "\u0301", "x".repeat(MAX_WEB_NAME + 1)])("refuses %p", (given) => expect(cleanWebName(given)).toBeNull());

  test("keeps zalgo on its own line", () => expect(cleanWebName(`B${"\u0335".repeat(40)}ia`)!.match(/\p{M}/gu)!.length).toBeLessThanOrEqual(2));
});

describe("riskOf", () => {
  const none = { device: 0, browser: 0, network: 0, email: 0 };
  test.each([
    [none, "none"], [{ ...none, network: 30 }, "look"], [{ ...none, browser: 5 }, "look"], [{ ...none, email: 2 }, "look"],
    [{ ...none, device: 1 }, "repeated"], [{ ...none, browser: 1, network: 1 }, "repeated"],
  ] as const)("%p is %p", (matches, risk) => expect(riskOf(matches)).toBe(risk));
});
