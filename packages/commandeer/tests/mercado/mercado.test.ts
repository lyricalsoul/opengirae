import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { bootstrapCommandeerWorkers, fakeCtx, sentMessages, TestFixtures, waitFor } from "@girae/tests";
import { and, eq, or } from "drizzle-orm";
import { db } from "@girae/database/index";
import { trades, userCards } from "@girae/database/schemas/cards";
import { tradeOffers } from "@girae/database/schemas/tradeMarket";
import { SettingsDB } from "@girae/database/settings";
import { TradeMarketDB } from "@girae/database/tradeMarket";
import type { TradeItem } from "@girae/database/tradeRules";
import TrocasCommand from "../../commands/cards/trocas";
import { drainTradeOutboxes } from "../../services/trade/market";

const c = (cardId: number, count = 1): TradeItem => ({ cardId, entryId: null, count });

describe("the trade market in the chat", () => {
  const [base, fx] = [new TestFixtures(), new TestFixtures()];
  let subcategoryId: number, enabled: boolean;
  type Player = { id: number; platformId: string };
  let ana: Player, bia: Player, anas: number, bias: number;

  beforeAll(async () => {
    await bootstrapCommandeerWorkers();
    enabled = await SettingsDB.isTradeMarketEnabled();
    await SettingsDB.setTradeMarketEnabled(true);
    const categoryId = (await base.category()).id;
    subcategoryId = (await base.subcategory({ categoryId, name: `Test Mercado Sub ${Bun.randomUUIDv7()}` })).id;
  });
  afterAll(async () => {
    await SettingsDB.setTradeMarketEnabled(enabled);
    await base.cleanup();
  });

  const player = async (displayName: string, language = 'pt'): Promise<Player> => {
    const { id, platformId } = await fx.user({ displayName, platform: 'telegram', platformId: String(7e12 + Math.floor(Math.random() * 1e12)), language });
    fx.onCleanup(async () => {
      await db.delete(trades).where(or(eq(trades.user1Id, id), eq(trades.user2Id, id)));
      await db.delete(userCards).where(eq(userCards.userId, id));
    });
    return { id, platformId };
  };
  beforeEach(async () => {
    [ana, bia] = [await player("Test Ana"), await player("Test *Bia*")];
    [anas, bias] = [(await fx.card({ name: "Card da Ana", subcategoryId })).id, (await fx.card({ name: "Card da Bia", subcategoryId })).id];
    await db.insert(userCards).values([{ userId: ana.id, cardId: anas, count: 2, tradable: true }, { userId: bia.id, cardId: bias, count: 2, tradable: true }]);
  });
  afterEach(() => fx.cleanup());

  const publish = async (userId: number, cardId: number) => {
    const result = await TradeMarketDB.publish(userId, { givesTroco: true, wantsWishlist: false, give: [], options: [[c(cardId)]] });
    if (!result.ok) throw new Error(result.reason);
    return result.listingId;
  };
  const offer = async (from: Player, to: Player, given: TradeItem[], picked: TradeItem[], previousOfferId?: number) => {
    const result = await TradeMarketDB.sendOffer(from.id, { toUserId: to.id, given, picked, previousOfferId });
    if (!result.ok) throw new Error(result.reason);
    return result.offerId;
  };
  const messageTo = (to: Player, text: string) => waitFor(() => sentMessages.find(m => String(m.chatId) === to.platformId && String(m.text ?? (m as any).caption).includes(text)), { label: `message with "${text}"` });
  const row = async (id: number) => (await db.select().from(tradeOffers).where(eq(tradeOffers.id, id)))[0]!;
  const countOf = async (userId: number, cardId: number) => (await db.select().from(userCards).where(and(eq(userCards.userId, userId), eq(userCards.cardId, cardId))))[0]?.count ?? 0;

  test("an offer arrives with both sides as the reader sees them, once", async () => {
    await publish(ana.id, bias);
    const id = await offer(bia, ana, [c(bias, 2)], [c(anas)]);
    await drainTradeOutboxes();
    const message = await messageTo(ana, 'quer trocar com você');
    const text = String(message!.text ?? (message as any).caption);
    expect(text.indexOf('Você dá')).toBeLessThan(text.indexOf('Card da Ana'));
    expect(text.indexOf('Card da Ana')).toBeLessThan(text.indexOf('Você recebe'));
    expect(text.indexOf('Você recebe')).toBeLessThan(text.indexOf('Card da Bia'));
    expect(text).toContain('2x');
    const buttons = JSON.stringify(message);
    expect(buttons).toContain(`pg:troca:0:${ana.platformId}:a${id}`);
    expect(buttons).toContain(`startapp=troca_${id}`);

    expect((await row(id)).notifiedAt).not.toBeNull();
    const before = sentMessages.filter(m => String(m.chatId) === ana.platformId).length;
    await drainTradeOutboxes();
    expect(sentMessages.filter(m => String(m.chatId) === ana.platformId)).toHaveLength(before);
  });

  test("someone who started nothing gets no message", async () => {
    await offer(bia, ana, [c(bias)], [c(anas)]);
    await publish(bia.id, anas);
    const back = await offer(ana, bia, [c(anas)], [c(bias)]);
    await drainTradeOutboxes();
    await messageTo(bia, 'quer trocar com você');
    expect((await row(back)).notifiedAt).not.toBeNull();
    expect(sentMessages.some(m => String(m.chatId) === ana.platformId)).toBe(false);
  });

  test("the button trades, and tells who sent the offer", async () => {
    const id = await offer(bia, ana, [c(bias)], [c(anas)]);
    const page = await TrocasCommand.answer(`a${id}`, 0, ana.platformId, 'telegram');
    expect(page.content).toContain('Troca feita');
    expect([await countOf(ana.id, bias), await countOf(bia.id, anas)]).toEqual([1, 1]);
    await drainTradeOutboxes();
    await messageTo(bia, 'aceitou sua proposta');
    expect((await row(id)).answerNotifiedAt).not.toBeNull();
    expect((await TrocasCommand.answer(`a${id}`, 0, ana.platformId, 'telegram')).content).toContain('não está mais aberta');
  });

  test("a forged button does nothing", async () => {
    const id = await offer(bia, ana, [c(bias)], [c(anas)]);
    const caio = await player("Test Caio");
    for (const arg of [`a${id}`, `d${id}`, 'a99999999999', 'x', '']) await TrocasCommand.answer(arg, 0, caio.platformId, 'telegram');
    expect((await row(id)).status).toBe('waiting');
    expect(await countOf(ana.id, anas)).toBe(2);
  });

  test("declining reaches who sent it", async () => {
    const id = await offer(bia, ana, [c(bias)], [c(anas)]);
    expect((await TrocasCommand.answer(`d${id}`, 0, ana.platformId, 'telegram')).content).toContain('Você recusou');
    await drainTradeOutboxes();
    await messageTo(bia, 'recusou sua proposta');
  });

  test("a counteroffer arrives even without a listing", async () => {
    const id = await offer(bia, ana, [c(bias)], [c(anas)]);
    await offer(ana, bia, [c(anas)], [c(bias, 2)], id);
    await drainTradeOutboxes();
    await messageTo(bia, 'fez uma contraproposta');
  });

  test("a match asks both players, and tells about a finished collection", async () => {
    const listing = await publish(ana.id, bias);
    // ana gets the last card of the collection
    // ana's listing fits, so the bot tells bia. saying yes asks ana, and only she can close the trade
    const match = await offer(ana, bia, [c(anas)], [c(bias)]);
    await db.update(tradeOffers).set({ kind: 'match', listingId: listing, notifiedAt: null }).where(eq(tradeOffers.id, match));
    await drainTradeOutboxes();
    expect(JSON.stringify(await messageTo(bia, 'combina com você'))).toContain('Quero trocar');
    expect((await TrocasCommand.answer(`a${match}`, 0, bia.platformId, 'telegram')).content).toContain('Proposta enviada');
    expect(await countOf(ana.id, bias)).toBe(0);
    await drainTradeOutboxes();
    await messageTo(ana, 'quer trocar com você');
    const [asked] = await db.select().from(tradeOffers).where(eq(tradeOffers.previousOfferId, match));
    await TrocasCommand.answer(`a${asked!.id}`, 0, ana.platformId, 'telegram');
    await drainTradeOutboxes();
    await messageTo(bia, 'aceitou sua proposta');
    await messageTo(ana, 'completou');
  });

  test("everyone reads it in their own language", async () => {
    const eve = await player("Test Eve", 'en');
    await db.insert(userCards).values({ userId: eve.id, cardId: anas, count: 1, tradable: true });
    await publish(eve.id, bias);
    await offer(bia, eve, [c(bias)], [c(anas)]);
    await drainTradeOutboxes();
    await messageTo(eve, 'You give');
  });

  test("/trocas says how many are waiting and opens the app", async () => {
    await offer(bia, ana, [c(bias)], [c(anas)]);
    await TrocasCommand.execute(fakeCtx({ name: 'trocas', authorId: ana.platformId, platform: 'telegram' }));
    const message = await waitFor(() => sentMessages.find(m => String(m.text).includes('1 proposta')), { label: '/trocas reply' });
    expect(JSON.stringify(message)).toContain('startapp=trocas');
  });

  test("/trocas is closed while the setting is off", async () => {
    await SettingsDB.setTradeMarketEnabled(false);
    try {
      await TrocasCommand.execute(fakeCtx({ name: 'trocas', authorId: ana.platformId, platform: 'telegram' }));
      await waitFor(() => sentMessages.some(m => String(m.text).includes('ainda não abriu')), { label: 'closed message' });
    } finally {
      await SettingsDB.setTradeMarketEnabled(true);
    }
  });

  test("the minute sweep and the daily check are wired", async () => {
    const cron = await Bun.file(new URL("../../cron.ts", import.meta.url)).text();
    expect(cron).toContain('drainTradeOutboxes()');
    expect(await Bun.file(new URL("../../index.ts", import.meta.url)).text()).toContain('CronJobs.runTradeMatches');
  });
});
