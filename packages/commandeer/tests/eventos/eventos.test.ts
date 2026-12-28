import { test, expect, describe, beforeAll, afterAll, afterEach, spyOn } from "bun:test";
import { eq } from "drizzle-orm";
import { sentMessages, bootstrapCommandeerWorkers, fakeCtx, TestFixtures, waitFor } from "@girae/tests";
import { db } from "@girae/database/index";
import { CardsDB } from "@girae/database/cards";
import { EventsDB } from "@girae/database/events";
import { cardDrawHistory, categories, userCards } from "@girae/database/schemas/cards";
import { users } from "@girae/database/schemas/users";
import { commandQueue } from "@girae/common/queue";
import { processCallback } from "@girae/common/inbound/callback";
import { resolveCardByIdOrName, resolveCategoryByIdOrName, resolveSubcategoryByIdOrName, resolveCommandArguments } from "../../services/commandArguments";
import { CommandArgumentType } from "@girae/common/commands";

const HOUR = 60 * 60 * 1000;

describe("events in the commands", () => {
  const fx = new TestFixtures();
  const tag = `Evc ${Date.now()}`;
  const telegramId = `test-festa-${Date.now()}`;
  const eventName = `${tag} Festa`;
  let userId: number, eventId: number, normalSub: number, eventSub: number, normalCard: number, eventCard: number;
  let random: ReturnType<typeof spyOn> | undefined;

  beforeAll(async () => {
    await bootstrapCommandeerWorkers();
    userId = (await fx.user({ displayName: "Test Festa", platform: 'telegram', platformId: telegramId })).id;
    fx.onCleanup(async () => {
      await db.delete(cardDrawHistory).where(eq(cardDrawHistory.userId, userId));
      await db.delete(userCards).where(eq(userCards.userId, userId));
    });
    const normal = (await fx.category({ name: `${tag} normal`, emoji: '⭐️' })).id;
    normalSub = (await fx.subcategory({ categoryId: normal, name: `${tag} aespa` })).id;
    normalCard = (await fx.card({ name: `${tag} Karina`, subcategoryId: normalSub })).id;
    const made = await EventsDB.create({ name: eventName, emoji: '🎆', drawImageUrl: 'https://example.com/festa.png', startsAt: new Date(Date.now() - HOUR), endsAt: new Date('2099-01-07T02:59:00Z') });
    if (!made.ok) throw new Error(made.reason);
    eventId = made.id;
    fx.onCleanup(async () => { await db.delete(categories).where(eq(categories.id, eventId)); });
    eventSub = (await fx.subcategory({ categoryId: eventId, name: `${tag} aespa` })).id;
    eventCard = (await fx.card({ name: `${tag} Winter`, subcategoryId: eventSub })).id;
    await fx.card({ name: `${tag} Giselle`, subcategoryId: eventSub });
  });
  afterEach(() => { random?.mockRestore(); random = undefined; });
  afterAll(() => fx.cleanup());

  const dates = (eventStartsAt: Date, eventEndsAt: Date, eventVisibleFrom = eventStartsAt) => db.update(categories).set({ eventStartsAt, eventEndsAt, eventVisibleFrom }).where(eq(categories.id, eventId));
  const on = () => dates(new Date(Date.now() - HOUR), new Date('2099-01-07T02:59:00Z'));

  const run = async (name: string, args: string[], chatId: string) => {
    const from = sentMessages.length;
    await commandQueue.add('executeCommand', fakeCtx({ name, args, authorId: telegramId, platform: 'telegram', chatId, workflowID: `wf-${Date.now()}-${Math.floor(performance.now() * 1000)}` }));
    return (text: string) => waitFor(() => sentMessages.slice(from).find(m => String(m.text ?? m.caption ?? '').includes(text)), { label: text });
  };
  const textOf = (m: any) => String(m.text ?? m.caption);
  const buttons = (m: any) => m.replyMarkup.inline_keyboard as { text: string; callback_data: string }[][];
  const usedDraws = async () => (await db.select({ used: users.usedDraws }).from(users).where(eq(users.id, userId)))[0]!.used;

  test("/girar puts the event above the categories, with its picture and until when", async () => {
    await on();
    const chat = `ev-${telegramId}-1`;
    const said = await run('girar', [], chat);
    const prompt = await said('Escolha uma categoria');
    expect(prompt.method).toBe('sendPhoto');
    expect(textOf(prompt)).toMatch(/giros restantes\.\n\n🎆 O evento <strong>.*Festa<\/strong> vai até <strong>06\/01 às 23:59<\/strong>\.\n\n🕹/);
    expect(buttons(prompt)[0]!.map(b => b.text)).toEqual([`🎆 ${eventName}`]);
    expect(buttons(prompt).flat().filter(b => b.text.includes(eventName))).toHaveLength(1);

    random = spyOn(Math, 'random').mockReturnValue(0.7);
    const before = await usedDraws();
    await processCallback(buttons(prompt)[0]![0]!.callback_data, telegramId, `c-${Date.now()}`, 'telegram', chat, prompt.id);
    const pick = await said('Escolha uma coleção de');
    expect(textOf(pick)).toContain(`1️⃣ — <strong>${tag} aespa</strong>`);
    await processCallback(buttons(pick)[0]![0]!.callback_data, telegramId, `d-${Date.now()}`, 'telegram', chat, prompt.id);
    const history = await waitFor(async () => (await db.select().from(cardDrawHistory).where(eq(cardDrawHistory.userId, userId)))[0], { label: 'the draw' });
    expect(history).toMatchObject({ categoryId: eventId, subcategoryId: eventSub });
    expect(await usedDraws()).toBe(before + 1);
  }, 20000);

  test("when it doesn't come, each normal category brings one collection with its emoji", async () => {
    await on();
    const chat = `ev-${telegramId}-2`;
    const said = await run('girar', [], chat);
    const prompt = await said('Escolha uma categoria');
    random = spyOn(Math, 'random').mockReturnValue(0.2);
    await processCallback(buttons(prompt)[0]![0]!.callback_data, telegramId, `e-${Date.now()}`, 'telegram', chat, prompt.id);
    expect(textOf(await said('O evento não veio desta vez. Escolha uma destas coleções:'))).toContain(`— ⭐️ <strong>${tag} aespa</strong>`);
  }, 20000);

  test("clicking after the end spends nothing", async () => {
    await on();
    const chat = `ev-${telegramId}-3`;
    const said = await run('girar', [], chat);
    const prompt = await said('Escolha uma categoria');
    const before = await usedDraws();
    await dates(new Date(Date.now() - 2 * HOUR), new Date(Date.now() - 1000));
    await processCallback(buttons(prompt)[0]![0]!.callback_data, telegramId, `f-${Date.now()}`, 'telegram', chat, prompt.id);
    await said('acabou. Seu giro não foi gasto. Use /girar para escolher outra categoria.');
    expect(await usedDraws()).toBe(before);

    const again = await (await run('girar', [], `ev-${telegramId}-4`))('Escolha uma categoria');
    expect(again.method).toBe('sendMessage');
    expect(textOf(again)).not.toContain('evento');
    const auto = await run('girarauto', ['3', ...eventName.toLowerCase().split(' ')], `ev-${telegramId}-5`);
    await auto('acabou. Escolha outra categoria.');
    expect(await usedDraws()).toBe(before);
  }, 20000);

  test("/girarauto takes the event by name", async () => {
    await on();
    const said = await run('girarauto', ['3', ...eventName.toLowerCase().split(' ')], `ev-${telegramId}-6`);
    await said('Você usou <strong>3</strong> giros');
  }, 20000);

  test("/clc by name shows the normal collection and then the cards of the event, even after it ends", async () => {
    await db.delete(userCards).where(eq(userCards.userId, userId));
    await db.insert(userCards).values([{ userId, cardId: normalCard, count: 1 }, { userId, cardId: eventCard, count: 1 }]);
    await dates(new Date(Date.now() - 2 * HOUR), new Date(Date.now() - 1000));
    const body = textOf(await (await run('clc', [`${tag} aespa`], `ev-${telegramId}-7`))('no total'));
    expect(body).toContain(`<code>${normalSub}</code>`);
    expect(body).toContain('Coleção 100% completa');
    expect(body).toMatch(new RegExp(`Karina</strong>[^\\n]*\\n\\n🎆 <strong>${eventName}</strong> \\(<code>1</code> de <strong>2</strong>\\)\\n[^\\n]*(Winter|Giselle)`));
    expect(body).toMatch(/Giselle<\/strong> 🎆/);

    // before the first start, not a word
    await dates(new Date(Date.now() + HOUR), new Date(Date.now() + 2 * HOUR));
    expect(textOf(await (await run('clc', [`${tag} aespa`], `ev-${telegramId}-8`))('no total'))).not.toContain('🎆');
  }, 20000);

  test("the pages of /clc go on into the event without losing or repeating a card", async () => {
    await on();
    for (let i = 0; i < 22; i++) await fx.card({ name: `${tag} n${i}`, subcategoryId: normalSub });
    const { default: Clc } = await import("../../commands/cards/clc");
    const pages = [await Clc.clcPage(`:${normalSub}`, 0, telegramId, 'telegram'), await Clc.clcPage(`:${normalSub}`, 1, telegramId, 'telegram')];
    expect(pages.map(p => p!.totalPages)).toEqual([2, 2]);
    expect(pages[1]!.hasNext).toBe(false);
    const ids = pages.flatMap(p => [...p!.content.matchAll(/^.. ?`(\d+)`\. \*\*Evc .* (?!aespa)/gmu)].map(m => m[1]));
    expect(ids).toHaveLength(25);
    expect(new Set(ids).size).toBe(25);
    expect(pages[0]!.content).not.toContain(eventName);
    expect(pages[1]!.content).toContain(eventName);
  });

  test("before the start, ids and names lead nowhere for players, and staff commands find them", async () => {
    await dates(new Date(Date.now() + HOUR), new Date(Date.now() + 2 * HOUR));
    expect((await resolveCardByIdOrName(String(eventCard))).ok).toBe(false);
    expect((await resolveCardByIdOrName(`${tag} Winter`)).ok).toBe(false);
    expect((await resolveSubcategoryByIdOrName(String(eventSub))).ok).toBe(false);
    expect((await resolveCategoryByIdOrName(eventName)).ok).toBe(false);
    const specs = [{ name: 'card', type: CommandArgumentType.CARD }] as any;
    const ctx = fakeCtx({ name: 'editcard', args: [String(eventCard)], authorId: telegramId, platform: 'telegram' });
    expect(await resolveCommandArguments(specs, ctx, { name: 'editcard', guards: ['isAdmin'] })).toMatchObject({ card: { id: eventCard } });
    await on();
    expect((await resolveSubcategoryByIdOrName(`${tag} aespa`))).toMatchObject({ ok: true, value: { id: normalSub } });
    expect((await resolveSubcategoryByIdOrName(String(eventSub)))).toMatchObject({ ok: true, value: { id: eventSub } });
  });
});
