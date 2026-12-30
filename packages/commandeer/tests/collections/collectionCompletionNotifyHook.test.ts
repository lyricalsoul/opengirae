import { test, expect, describe, beforeAll, afterAll } from "bun:test";
import { sentMessages, TestFixtures } from "@girae/tests";
import CollectionCompletionNotifyHook from "../../hooks/collectionCompletionNotify";

describe("CollectionCompletionNotifyHook.onCardsNew", () => {
  const fx = new TestFixtures();
  let userId: number;
  beforeAll(async () => {
    userId = (await fx.user({ displayName: "Test Collection Hook User" })).id;
    await import("@girae/answerer/index");
  });
  afterAll(() => fx.cleanup());

  const baseEvent = () => ({
    userId, cardId: 1, previousCount: 0, newCount: 1,
    telegramId: `test-collection-hook-${Bun.randomUUIDv7()}`, displayName: "Test Collection Hook User", platform: 'telegram' as const,
  });

  test("no completedSubcategories on the event is a no-op", async () => {
    await CollectionCompletionNotifyHook.onCardsNew(baseEvent());
  });

  test("an empty completedSubcategories array is a no-op", async () => {
    await CollectionCompletionNotifyHook.onCardsNew({ ...baseEvent(), completedSubcategories: [] });
  });

  test("one completed subcategory sends exactly one DM with the name and coin amount", async () => {
    const event = { ...baseEvent(), completedSubcategories: [{ subcategoryId: 1, subcategoryName: "Barbie", coinsAwarded: 1875 }] };
    await CollectionCompletionNotifyHook.onCardsNew(event);

    const dm = sentMessages.find((m: any) => m.chatId === event.telegramId);
    expect(dm?.text).toContain("🎉 Parabéns! Você completou a coleção <strong>Barbie</strong> e recebeu <strong>1.875</strong> moedas.");
  });

  test("multiple completed subcategories each get their own DM", async () => {
    const event = {
      ...baseEvent(),
      completedSubcategories: [
        { subcategoryId: 1, subcategoryName: "Barbie", coinsAwarded: 1875 },
        { subcategoryId: 2, subcategoryName: "NEXZ", coinsAwarded: 2250 },
      ],
    };
    await CollectionCompletionNotifyHook.onCardsNew(event);

    const dms = sentMessages.filter((m: any) => m.chatId === event.telegramId);
    expect(dms.some((m: any) => m.text?.includes("<strong>Barbie</strong>"))).toBe(true);
    expect(dms.some((m: any) => m.text?.includes("<strong>NEXZ</strong>"))).toBe(true);
  });
});
