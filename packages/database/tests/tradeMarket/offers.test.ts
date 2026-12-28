import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { TestFixtures } from "@girae/tests";
import { and, eq, inArray, or, sql } from "drizzle-orm";
import { db } from "../../index";
import { cards, trades, userCards, wishlist } from "../../schemas/cards";
import { userDiscoteca } from "../../schemas/discoteca";
import { tradeListings, tradeOffers } from "../../schemas/tradeMarket";
import { users } from "../../schemas/users";
import { TradeMarketDB, type NewListing } from "../../tradeMarket";
import { MAX_OFFERS_TO_ONE_PER_DAY, type TradeItem } from "../../tradeRules";

const c = (cardId: number, count = 1): TradeItem => ({ cardId, entryId: null, count });
const e = (entryId: number, count = 1): TradeItem => ({ cardId: null, entryId, count });

describe("trade market offers", () => {
  // the rarities outlive each test's own rows
  const [base, fx] = [new TestFixtures(), new TestFixtures()];
  let common: number, rare: number;
  let ana: number, bia: number, anas: number, bias: number, biasRare: number, anasRare: number;

  beforeAll(async () => {
    common = (await base.rarity({ name: `Test Market Common ${Bun.randomUUIDv7()}`, weight: 70 })).id;
    rare = (await base.rarity({ name: `Test Market Rare ${Bun.randomUUIDv7()}`, weight: 5 })).id;
  });

  const card = async (rarityId = common) => (await fx.card({ name: `Test Market Card ${Bun.randomUUIDv7()}`, rarityId })).id;
  const own = (userId: number, cardId: number, count = 1, tradable = true) => db.insert(userCards).values({ userId, cardId, count, tradable });
  const countOf = async (userId: number, cardId: number) =>
    (await db.select().from(userCards).where(and(eq(userCards.userId, userId), eq(userCards.cardId, cardId))))[0]?.count ?? 0;
  const player = async (name: string) => {
    const { id } = await fx.user({ displayName: name });
    fx.onCleanup(async () => {
      await db.delete(trades).where(or(eq(trades.user1Id, id), eq(trades.user2Id, id)));
      await db.delete(userCards).where(eq(userCards.userId, id));
      await db.delete(userDiscoteca).where(eq(userDiscoteca.userId, id));
      await db.delete(wishlist).where(eq(wishlist.userId, id));
    });
    return id;
  };
  const list = async (userId: number, more: Partial<NewListing>) => {
    const result = await TradeMarketDB.publish(userId, { givesTroco: true, wantsWishlist: false, give: [], options: [], ...more });
    if (!result.ok) throw new Error(result.reason);
    return result.listingId;
  };
  const send = (from: number, toUserId: number, given: TradeItem[], picked: TradeItem[], more: { listingId?: number; previousOfferId?: number } = {}) =>
    TradeMarketDB.sendOffer(from, { toUserId, given, picked, ...more });
  const sent = async (...args: Parameters<typeof send>) => {
    const result = await send(...args);
    if (!result.ok) throw new Error(result.reason);
    return result.offerId;
  };
  const offerRow = async (id: number) => (await db.select().from(tradeOffers).where(eq(tradeOffers.id, id)))[0]!;
  const listingStatus = async (id: number) => (await db.select().from(tradeListings).where(eq(tradeListings.id, id)))[0]!.status;

  beforeEach(async () => {
    [ana, bia] = [await player("Test Ana"), await player("Test Bia")];
    [anas, bias, anasRare, biasRare] = [await card(), await card(), await card(rare), await card(rare)];
    await own(ana, anas, 3);
    await own(ana, anasRare);
    await own(bia, bias, 3);
    await own(bia, biasRare);
  });

  afterEach(() => fx.cleanup());
  afterAll(() => base.cleanup());

  describe("a trade on a listing", () => {
    test("moves both sides once the owner says yes, and leaves the listing open", async () => {
      const listing = await list(ana, { options: [[c(bias, 2)]] });
      const waiting = await sent(bia, ana, [c(biasRare)], [c(anasRare)], { listingId: listing });
      const offer = await sent(bia, ana, [c(bias, 2)], [c(anas, 2)], { listingId: listing });
      // exactly what the listing asks for, and still nothing moves before the owner says yes
      expect([await countOf(ana, bias), await listingStatus(listing)]).toEqual([0, 'open']);

      expect(await TradeMarketDB.acceptOffer(ana, offer)).toEqual({ ok: true, sent: false });

      expect([await countOf(ana, bias), await countOf(bia, bias), await countOf(ana, anas), await countOf(bia, anas)]).toEqual([2, 1, 1, 2]);
      expect(await listingStatus(listing)).toBe('open');
      expect((await offerRow(waiting)).status).toBe('waiting');
      expect(((await offerRow(offer)).gains as any).cards).toHaveLength(2);
    });

    test("two accepted at once: one trade, the other is gone", async () => {
      const caio = await player("Test Caio");
      await own(caio, bias);
      const listing = await list(ana, { givesTroco: false, give: [c(anasRare)], options: [[c(bias)]] });
      const offers = [await sent(bia, ana, [c(bias)], [c(anasRare)], { listingId: listing }), await sent(caio, ana, [c(bias)], [c(anasRare)], { listingId: listing })];
      const results = await Promise.all(offers.map(id => TradeMarketDB.acceptOffer(ana, id)));
      expect(results.filter(r => r.ok)).toHaveLength(1);
      expect(results.find(r => !r.ok)).toEqual({ ok: false, reason: 'gone' });
      expect(await countOf(bia, anasRare) + await countOf(caio, anasRare)).toBe(1);
    });

    test("an id that is a card and an album at once moves only the one asked for", async () => {
      const album = (await fx.discotecaEntry({ type: 'album', rarityId: common })).id;
      // the same number as a card
      const made = await db.execute(sql`INSERT INTO cards (id, name, "rarityId") OVERRIDING SYSTEM VALUE VALUES (${album}, 'Test Market Twin', ${common}) ON CONFLICT DO NOTHING`);
      if (made.rowCount) fx.onCleanup(async () => {
        await db.delete(userCards).where(eq(userCards.cardId, album));
        await db.delete(cards).where(eq(cards.id, album));
      });
      await own(bia, album);
      await db.insert(userDiscoteca).values({ userId: bia, entryId: album, count: 1, tradable: true });
      const offer = await sent(bia, ana, [e(album)], [c(anas)]);
      expect((await TradeMarketDB.acceptOffer(ana, offer)).ok).toBe(true);
      expect(await countOf(bia, album)).toBe(1);
      expect(await db.$count(userDiscoteca, and(eq(userDiscoteca.userId, ana), eq(userDiscoteca.entryId, album)))).toBe(1);
    });
  });

  describe("offers", () => {
    test("accepting one moves both sides, once", async () => {
      const offer = await sent(bia, ana, [c(bias, 2)], [c(anasRare)]);
      expect(await TradeMarketDB.acceptOffer(bia, offer)).toEqual({ ok: false, reason: 'gone' });
      const results = await Promise.all([TradeMarketDB.acceptOffer(ana, offer), TradeMarketDB.acceptOffer(ana, offer)]);
      expect(results.filter(r => r.ok)).toHaveLength(1);
      expect([await countOf(ana, bias), await countOf(bia, anasRare)]).toEqual([2, 1]);
      expect(await offerRow(offer)).toMatchObject({ status: 'accepted', answerNotifiedAt: null });
    });

    test("sending marks yours as trocável, and asks only for theirs that are", async () => {
      await db.update(userCards).set({ tradable: false }).where(inArray(userCards.userId, [ana, bia]));
      expect(await send(bia, ana, [c(bias)], [c(anas)])).toEqual({ ok: false, reason: 'unavailable' });
      expect((await db.select().from(userCards).where(and(eq(userCards.userId, bia), eq(userCards.cardId, bias))))[0]!.tradable).toBe(false);
      await db.update(userCards).set({ tradable: true }).where(eq(userCards.userId, ana));
      expect((await send(bia, ana, [c(bias)], [c(anas)])).ok).toBe(true);
      expect((await db.select().from(userCards).where(and(eq(userCards.userId, bia), eq(userCards.cardId, bias))))[0]!.tradable).toBe(true);
    });

    test("an item sold or unmarked in the meantime stops the trade", async () => {
      const offer = await sent(bia, ana, [c(bias)], [c(anas)]);
      const theirs = and(eq(userCards.userId, bia), eq(userCards.cardId, bias));
      await db.update(userCards).set({ tradable: false }).where(theirs);
      expect(await TradeMarketDB.acceptOffer(ana, offer)).toEqual({ ok: false, reason: 'unavailable' });
      await db.delete(userCards).where(theirs);
      expect(await TradeMarketDB.acceptOffer(ana, offer)).toEqual({ ok: false, reason: 'unavailable' });
      expect(await countOf(ana, anas)).toBe(3);
      expect((await offerRow(offer)).status).toBe('waiting');
    });

    test("a listing that gives the troco list stays open after a trade, and so do its other offers", async () => {
      const listing = await list(ana, { options: [[c(bias)]] });
      const offers = [await sent(bia, ana, [c(bias)], [c(anasRare)], { listingId: listing }), await sent(bia, ana, [c(bias)], [c(anas)], { listingId: listing })];
      expect((await TradeMarketDB.acceptOffer(ana, offers[0]!)).ok).toBe(true);
      expect([await listingStatus(listing), (await offerRow(offers[1]!)).status]).toEqual(['open', 'waiting']);
      expect((await TradeMarketDB.acceptOffer(ana, offers[1]!)).ok).toBe(true);
      expect(await countOf(ana, bias)).toBe(2);
    });

    test("one that gives something specific stays open until that runs out", async () => {
      const listing = await list(ana, { givesTroco: false, give: [c(anas, 2)], options: [[c(bias)]] });
      const offers = [await sent(bia, ana, [c(bias)], [c(anas)], { listingId: listing }), await sent(bia, ana, [c(bias)], [c(anas)], { listingId: listing }), await sent(bia, ana, [c(bias)], [c(anas)], { listingId: listing })];
      await TradeMarketDB.acceptOffer(ana, offers[0]!);
      expect(await listingStatus(listing)).toBe('open');
      await TradeMarketDB.acceptOffer(ana, offers[1]!);
      expect([await listingStatus(listing), (await offerRow(offers[2]!)).status]).toEqual(['traded', 'cancelled']);
    });

    test("closing a listing cancels its offers", async () => {
      const listing = await list(ana, { options: [[c(bias)]] });
      const offer = await sent(bia, ana, [c(bias)], [c(anasRare)], { listingId: listing });
      await TradeMarketDB.closeListing(ana, listing);
      expect((await offerRow(offer)).status).toBe('cancelled');
      expect(await send(bia, ana, [c(bias)], [c(anas)], { listingId: listing })).toEqual({ ok: false, reason: 'gone' });
    });

    test("a counteroffer closes the first, goes back and keeps the listing", async () => {
      const listing = await list(ana, { options: [[c(bias)]] });
      const first = await sent(bia, ana, [c(bias)], [c(anasRare)], { listingId: listing });
      const counter = await sent(ana, bia, [c(anas)], [c(bias)], { previousOfferId: first });
      expect((await offerRow(first)).status).toBe('countered');
      expect(await offerRow(counter)).toMatchObject({ fromUserId: ana, toUserId: bia, previousOfferId: first, listingId: listing, notifiedAt: null });
      expect(await send(ana, bia, [c(anas)], [c(bias)], { previousOfferId: first })).toEqual({ ok: false, reason: 'gone' });
      expect((await TradeMarketDB.acceptOffer(bia, counter)).ok).toBe(true);
      expect(await listingStatus(listing)).toBe('open');
    });

    test("nobody counters or declines someone else's offer", async () => {
      const caio = await player("Test Caio");
      await own(caio, anas);
      const offer = await sent(bia, ana, [c(bias)], [c(anas)]);
      expect(await send(caio, bia, [c(anas)], [c(bias)], { previousOfferId: offer })).toEqual({ ok: false, reason: 'gone' });
      expect(await TradeMarketDB.declineOffer(caio, offer)).toBe(false);
      expect(await TradeMarketDB.cancelOffer(ana, offer)).toBe(false);
      expect(await TradeMarketDB.declineOffer(ana, offer)).toBe(true);
      expect(await TradeMarketDB.declineOffer(ana, offer)).toBe(false);
      expect(await offerRow(offer)).toMatchObject({ status: 'declined', answerNotifiedAt: null });
    });

    test("only someone who started trading gets a message", async () => {
      expect((await offerRow(await sent(bia, ana, [c(bias)], [c(anas)]))).notifiedAt).not.toBeNull();
      // bia is waiting on that one
      expect((await offerRow(await sent(ana, bia, [c(anas)], [c(bias)]))).notifiedAt).toBeNull();
      const caio = await player("Test Caio");
      await own(caio, bias);
      await list(caio, { options: [[c(anas)]] });
      expect((await offerRow(await sent(ana, caio, [c(anas)], [c(bias)]))).notifiedAt).toBeNull();
    });

    test("3 to the same player, even sent at the same time", async () => {
      const results = await Promise.all(Array.from({ length: 5 }, () => send(bia, ana, [c(bias)], [c(anas)])));
      expect(results.filter(r => r.ok)).toHaveLength(3);
      expect(results.find(r => !r.ok)).toEqual({ ok: false, reason: 'too_many_to_player' });
    });

    test("10 a day to the same player, even when the others were taken back", async () => {
      const offers: number[] = [];
      for (let i = 0; i < MAX_OFFERS_TO_ONE_PER_DAY; i++) {
        offers.push(await sent(ana, bia, [c(anas)], [c(bias)]));
        expect(await TradeMarketDB.cancelOffer(ana, offers[i]!)).toBe(true);
      }
      expect(await send(ana, bia, [c(anas)], [c(bias)])).toEqual({ ok: false, reason: 'too_many_today' });
      // an answer to them still goes through, and so does tomorrow's offer
      const theirs = await sent(bia, ana, [c(bias)], [c(anas)]);
      await sent(ana, bia, [c(anas)], [c(bias)], { previousOfferId: theirs });
      await db.update(tradeOffers).set({ createdAt: new Date(Date.now() - 25 * 60 * 60 * 1000) }).where(inArray(tradeOffers.id, offers));
      expect((await send(ana, bia, [c(anas)], [c(bias)])).ok).toBe(true);
    });

    test("20 waiting in all", async () => {
      await db.insert(tradeOffers).values(Array.from({ length: 20 }, () => ({ fromUserId: ana, toUserId: bia, expiresAt: new Date(Date.now() + 60_000) })));
      const caio = await player("Test Caio");
      await own(caio, bias);
      expect(await send(ana, caio, [c(anas)], [c(bias)])).toEqual({ ok: false, reason: 'too_many_offers' });
    });

    test("not to yourself, a private or a banned player", async () => {
      expect(await send(ana, ana, [c(anas)], [c(anasRare)])).toEqual({ ok: false, reason: 'own' });
      await db.update(users).set({ privacyMode: true }).where(eq(users.id, ana));
      expect(await send(bia, ana, [c(bias)], [c(anas)])).toEqual({ ok: false, reason: 'gone' });
      expect(await send(bia, 2_000_000_000, [c(bias)], [c(anas)])).toEqual({ ok: false, reason: 'gone' });
      expect(await send(bia, ana, [c(bias)], [c(bias)])).toEqual({ ok: false, reason: 'both_sides' });
    });

    test("saying yes to a match sends the owner of the listing an offer", async () => {
      const listing = await list(ana, { options: [[c(bias)]] });
      const match = await sent(ana, bia, [c(anas)], [c(bias)]);
      await db.update(tradeOffers).set({ kind: 'match', listingId: listing }).where(eq(tradeOffers.id, match));
      expect(await TradeMarketDB.acceptOffer(ana, match)).toEqual({ ok: false, reason: 'gone' });

      const answers = await Promise.all([1, 2].map(() => TradeMarketDB.acceptOffer(bia, match)));
      expect(answers.filter(r => r.ok)).toEqual([{ ok: true, sent: true }]);
      expect([await countOf(bia, anas), await countOf(ana, bias)]).toEqual([0, 0]);
      expect((await TradeMarketDB.getOffers(bia, 'received', { limit: 10, offset: 0 })).rows).toEqual([]);
      const { rows: [offer] } = await TradeMarketDB.getOffers(ana, 'received', { limit: 10, offset: 0 });
      expect(offer).toMatchObject({ kind: 'offer', status: 'waiting', listingId: listing, from: [c(bias)], to: [c(anas)] });
      expect(await TradeMarketDB.getOffer(offer!.id)).toMatchObject({ isCounter: false, notifiedAt: null });

      expect(await TradeMarketDB.acceptOffer(ana, offer!.id)).toEqual({ ok: true, sent: false });
      expect([await countOf(bia, anas), await countOf(ana, bias)]).toEqual([1, 1]);
      expect(await listingStatus(listing)).toBe('open');
    });

    test("a match for an item one of them no longer has goes nowhere", async () => {
      const listing = await list(ana, { options: [[c(bias)]] });
      const match = await sent(ana, bia, [c(anas)], [c(bias)]);
      await db.update(tradeOffers).set({ kind: 'match', listingId: listing }).where(eq(tradeOffers.id, match));
      await db.delete(userCards).where(eq(userCards.userId, bia));
      expect(await TradeMarketDB.acceptOffer(bia, match)).toEqual({ ok: false, reason: 'unavailable' });
      expect((await offerRow(match)).status).toBe('waiting');
    });

    test("old offers and listings expire, and can't be accepted a moment before", async () => {
      const listing = await list(ana, { options: [[c(bias)]] });
      const onListing = await sent(bia, ana, [c(bias)], [c(anasRare)], { listingId: listing });
      const old = await sent(bia, ana, [c(bias)], [c(anas)]);
      const past = new Date(Date.now() - 1000);
      await db.update(tradeListings).set({ expiresAt: past }).where(eq(tradeListings.id, listing));
      await db.update(tradeOffers).set({ expiresAt: past }).where(eq(tradeOffers.id, old));
      expect(await TradeMarketDB.acceptOffer(ana, old)).toEqual({ ok: false, reason: 'gone' });
      expect(await TradeMarketDB.acceptOffer(ana, onListing)).toEqual({ ok: false, reason: 'gone' });
      await TradeMarketDB.expireOld();
      expect(await listingStatus(listing)).toBe('expired');
      expect([(await offerRow(old)).status, (await offerRow(onListing)).status]).toEqual(['expired', 'cancelled']);
    });

    test("a message is claimed by one sweep only", async () => {
      await list(ana, { options: [[c(bias)]] });
      const id = await sent(bia, ana, [c(bias)], [c(anas)]);
      expect((await TradeMarketDB.getUnsent(1000)).offers).toContain(id);
      expect((await Promise.all([1, 2, 3].map(() => TradeMarketDB.claimMessage(id, 'offer')))).filter(Boolean)).toHaveLength(1);
      expect((await TradeMarketDB.getUnsent(1000)).offers).not.toContain(id);

      expect((await TradeMarketDB.getUnsent(1000)).answers).not.toContain(id);
      await TradeMarketDB.declineOffer(ana, id);
      expect((await TradeMarketDB.getUnsent(1000)).answers).toContain(id);
      expect([await TradeMarketDB.claimMessage(id, 'answer'), await TradeMarketDB.claimMessage(id, 'answer')]).toEqual([true, false]);
    });

    test("one offer comes with both players and what each gives", async () => {
      const listingId = await list(ana, { options: [[c(bias)]] });
      const id = await sent(bia, ana, [c(bias, 2)], [c(anas)], { listingId });
      expect(await TradeMarketDB.getOffer(id)).toMatchObject({ id, givesTroco: true, from: { id: bia, name: "Test Bia", items: [c(bias, 2)] }, to: { id: ana, name: "Test Ana", items: [c(anas)] } });
      expect(await TradeMarketDB.countWaiting(ana)).toBe(1);
      expect(await TradeMarketDB.countWaiting(bia)).toBe(0);
      expect(await TradeMarketDB.getOffer(2147483647)).toBeNull();
    });

    test("the inbox shows waiting ones first, a page at a time", async () => {
      const first = await sent(bia, ana, [c(bias)], [c(anas)]);
      const second = await sent(bia, ana, [c(bias, 2)], [c(anasRare)]);
      await TradeMarketDB.declineOffer(ana, second);
      const { rows, total } = await TradeMarketDB.getOffers(ana, 'received', { limit: 1, offset: 0 });
      expect(total).toBe(2);
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ id: first, otherUserId: bia, otherName: "Test Bia", from: [c(bias)], to: [c(anas)] });
      expect((await TradeMarketDB.getOffers(bia, 'sent', { limit: 10, offset: 0 })).rows.map(r => r.id)).toEqual([first, second]);
      expect((await TradeMarketDB.getOffers(bia, 'received', { limit: 10, offset: 0 })).total).toBe(0);
    });
  });
});
