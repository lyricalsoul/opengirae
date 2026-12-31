import { afterAll, beforeAll, expect, mock, test } from "bun:test";
import { TestFixtures } from "../../../../../packages/tests";
import { eq, inArray, or } from "drizzle-orm";
import { AuctionsDB } from "@girae/database/auctions";
import { db } from "@girae/database/index";
import { auctionBids, auctions } from "@girae/database/schemas/cards";
import { categories, userCards, wishlist } from "@girae/database/schemas/cards";
import { tradeListings, tradeOffers } from "@girae/database/schemas/tradeMarket";
import { settings } from "@girae/database/schemas/settings";
import { PlayerSessionsDB } from "@girae/database/playerSessions";
import { UsersDB } from "@girae/database/users";
import type { MarketTab } from "../../landing/play/keys";

mock.module("#lib/server/env.ts", () => ({ env: { TELEGRAM_TOKEN: "test-token-not-a-real-secret" } }));
const { createCaller } = await import("../../trpc/router");
const { marketPage } = await import("./market");

const fx = new TestFixtures();
const word = `Testmarket${Bun.randomUUIDv7()}`;
let me: number, ana: number, wish: number, mine: number, was: boolean;
let api: ReturnType<typeof createCaller>["telegram"], hers: typeof api;

const player = async (name: string) => {
	const platformId = String(940_000_000_000 + Math.floor(Math.random() * 1e9));
	const { id } = await fx.user({ displayName: name, platform: "telegram", platformId });
	return { id, api: createCaller({ sessionToken: await PlayerSessionsDB.create("telegram", platformId) } as any).telegram };
};
const see = async (tab: MarketTab | undefined, query = "", userId = me) => (await marketPage((await UsersDB.getUserById(userId))!, tab, new URL(`https://girae.io/?${query}`)))!;
const shown = async (tab: MarketTab | undefined, query = "", userId = me) => (await see(tab, query, userId)).shown as any;

beforeAll(async () => {
	was = (await db.select().from(settings))[0]!.enableTradeMarket;
	await db.update(settings).set({ enableTradeMarket: true });
	({ id: me, api } = await player("Test Market Me"));
	({ id: ana, api: hers } = await player("Test Market Ana"));
	const rarityId = (await fx.rarity({ name: `${word} rarity`, auctionBaseValue: 10_000 })).id;
	const { id: categoryId } = await fx.category();
	const { id: subcategoryId } = await fx.subcategory({ categoryId, name: `${word} sub` });
	[wish, mine] = [(await fx.card({ name: `${word} wish`, rarityId, subcategoryId })).id, (await fx.card({ name: `${word} mine`, rarityId, subcategoryId })).id];
	await db.insert(userCards).values([{ userId: me, cardId: mine, count: 3, tradable: true }, { userId: ana, cardId: wish, count: 2, tradable: true }]);
	await db.insert(wishlist).values([{ userId: me, cardId: wish, position: 0 }, { userId: ana, cardId: mine, position: 0 }]);
});
afterAll(async () => {
	const both = [me, ana];
	const lots = db.select({ id: auctions.id }).from(auctions).where(inArray(auctions.sellerId, both));
	await db.delete(auctionBids).where(inArray(auctionBids.auctionId, lots));
	await db.delete(auctions).where(inArray(auctions.sellerId, both));
	await db.delete(tradeOffers).where(or(inArray(tradeOffers.fromUserId, both), inArray(tradeOffers.toUserId, both)));
	await db.delete(tradeListings).where(inArray(tradeListings.userId, both));
	await db.delete(userCards).where(inArray(userCards.userId, both));
	await db.delete(wishlist).where(inArray(wishlist.userId, both));
	await db.update(settings).set({ enableTradeMarket: was });
	await fx.cleanup();
});

test("from a card of the wishlist to a trade that was made", async () => {
	const posted = await hers.trades.publish({ givesTroco: true, wantsWishlist: true, give: [], options: [] });
	if (!posted.ok) throw new Error(posted.reason);
	expect((await shown(undefined)).wished.rows.map((r: any) => [r.cardId, r.from.listingId])).toEqual([[wish, posted.listingId]]);
	expect((await shown(undefined, `quer=${wish}`)).rows).toEqual([expect.objectContaining({ userId: ana, listingId: posted.listingId })]);
	expect((await shown(undefined, `q=${word}`)).rows.length).toBe(2);

	// both sides are filled in: she wants only one thing i have
	const trade = await shown(undefined, `anuncio=${posted.listingId}&quer=${wish}`);
	expect([trade.given[0].cardId, trade.picked[0].cardId, trade.picked[0].owned]).toEqual([mine, wish, 2]);
	const pick = (cardId: number) => [{ cardId, entryId: null, count: 1 }];
	const sent = await api.trades.send({ toUserId: ana, listingId: posted.listingId, given: pick(mine), picked: pick(wish) });
	if (!sent.ok) throw new Error(sent.reason);

	expect((await see(undefined, "", ana)).waiting).toBeGreaterThan(0);
	const open = (await shown("propostas", `proposta=${sent.offerId}`, ana)).open;
	expect([open.box, open.status, open.mine[0].cardId, open.mine[0].owned]).toEqual(["received", "waiting", wish, 2]);
	expect((await shown("propostas", `proposta=${sent.offerId}&mudar=`, ana)).trade.offer.id).toBe(sent.offerId);
	// only who got it can answer it with another
	expect((await shown("propostas", `proposta=${sent.offerId}&mudar=`)).trade).toBeNull();
	expect(await hers.trades.answer({ offerId: sent.offerId, accept: true })).toEqual({ ok: true, sent: false });
	expect((await shown("propostas", `caixa=enviadas&proposta=${sent.offerId}`)).open.status).toBe("accepted");
});

test("an offer that ran out isn't shown as waiting", async () => {
	const sent = await hers.trades.send({ toUserId: me, given: [{ cardId: wish, entryId: null, count: 1 }], picked: [{ cardId: mine, entryId: null, count: 1 }] });
	if (!sent.ok) throw new Error(sent.reason);
	await db.update(tradeOffers).set({ expiresAt: new Date(Date.now() - 1000) }).where(eq(tradeOffers.id, sent.offerId));
	expect((await shown("propostas", `proposta=${sent.offerId}`)).open.status).toBe("expired");
	expect((await see(undefined)).waiting).toBe(0);
});

test("an auction, for who sells and for who bids", async () => {
	expect((await shown("anunciar", "tipo=leilao")).left).toBe(3);
	const started = await api.auctions.create({ cardId: mine });
	if (!started.ok) throw new Error(started.reason);
	const { id, startingBid } = started.auction;
	expect((await shown("anunciar", "tipo=leilao")).left).toBe(2);
	expect((await shown("leiloes", "ver=meus")).rows).toEqual([expect.objectContaining({ id, mine: true, standing: null, price: startingBid })]);

	await UsersDB.addCoins(ana, 1_000_000);
	expect((await hers.auctions.bid({ auctionId: id, amount: startingBid })).ok).toBe(true);
	const { open } = await shown("leiloes", `leilao=${id}`, ana);
	expect(open).toMatchObject({ standing: "leading", mine: false, bids: [{ name: "Test Market Ana", amount: startingBid }] });
	// nobody's id goes to the page
	expect(JSON.stringify(open)).not.toMatch(/bidderId|sellerId|currentBidderId/);
	const third = await player("Test Market Bia");
	await UsersDB.addCoins(third.id, 1_000_000);
	expect((await third.api.auctions.bid({ auctionId: id, amount: startingBid + started.auction.bidIncrement })).ok).toBe(true);
	expect((await shown("leiloes", "ver=lances", ana)).rows[0].standing).toBe("outbid");
	expect((await api.auctions.cancel({ auctionId: id })).ok).toBe(true);
	expect((await shown("leiloes", "ver=lances", ana)).rows[0]).toMatchObject({ status: "cancelled", standing: null });
	expect((await shown("leiloes", `q=${word}`)).rows).toEqual([]);
});

test("the ones ending first come first", async () => {
	const { rows } = await AuctionsDB.listActiveAuctions({ sortBy: "ending", limit: 100 });
	const ends = rows.map((r) => r.auction.expiresAt.getTime());
	expect(ends).toEqual([...ends].sort((a, b) => a - b));
});

test("made up addresses, a card nobody has seen yet, and trades turned off", async () => {
	for (const odd of ["anuncio=999999999", "jogador=0", `jogador=${me}`, "anuncio=x"]) expect((await shown(undefined, odd)).trade ?? null).toBeNull();
	for (const odd of ["quer=x", "quer=999999999", "pagina=1e99", "antes=x"]) expect((await shown(undefined, odd)).view).toBe("home");
	expect((await shown("propostas", "proposta=99999999999")).view).toBe("offers");
	expect((await shown("leiloes", "leilao=999999999")).open).toBeNull();
	const { id: categoryId } = await fx.category();
	await db.update(categories).set({ eventVisibleFrom: new Date(Date.now() + 86_400_000), eventStartsAt: new Date(Date.now() + 86_400_000), eventEndsAt: new Date(Date.now() + 2 * 86_400_000) }).where(eq(categories.id, categoryId));
	const hidden = (await fx.card({ name: `${word} hidden`, subcategoryId: (await fx.subcategory({ categoryId, name: `${word} event` })).id })).id;
	expect((await shown(undefined, `quer=${hidden}`)).view).toBe("home");
	expect((await shown("anunciar", `quer=${hidden}`)).want).toBeNull();

	await db.update(settings).set({ enableTradeMarket: false });
	expect(await marketPage((await UsersDB.getUserById(me))!, undefined, new URL("https://girae.io/"))).toBeNull();
	expect(await see("anunciar")).toMatchObject({ trades: false, shown: { kind: "auction" } });
	expect((await shown("leiloes")).view).toBe("auctions");
	await db.update(settings).set({ enableTradeMarket: true });
});
