import { afterAll, beforeAll, expect, mock, test } from "bun:test";
import { TestFixtures } from "../../../../../packages/tests";
import { seedStorefront } from "../../../../../packages/tests/storefront";
import { eq } from "drizzle-orm";
import { db } from "@girae/database/index";
import { cards, categories } from "@girae/database/schemas/cards";
import { PlayerSessionsDB } from "@girae/database/playerSessions";
import { StorefrontDB } from "@girae/database/storefront";
import { UsersDB } from "@girae/database/users";
import { VanitiesDB } from "@girae/database/vanities";

mock.module("$env/dynamic/private", () => ({ env: { TELEGRAM_TOKEN: "test-token-not-a-real-secret" } }));
const { createCaller } = await import("../../trpc/router");
const { sectionPage, storePage } = await import("./store");

const fx = new TestFixtures();
const platformId = String(930_000_000_000 + Math.floor(Math.random() * 1e9));
const word = `Teststore${Bun.randomUUIDv7()}`;
let id: number, cardIds: number[], items: number[];
let api: ReturnType<typeof createCaller>["telegram"];
const me = async () => ({ state: "ready" as const, platform: "telegram" as const, platformId, user: (await UsersDB.getUserById(id))! });
const list = async (query: string) => (await sectionPage(await me(), "stickers", new URL(`https://girae.io/beta/loja/stickers?${query}`))).items.rows.map((r) => r.id);

beforeAll(async () => {
	id = (await fx.user({ displayName: "Test Store", platform: "telegram", platformId })).id;
	await UsersDB.addCoins(id, 1_000_000);
	({ cardIds } = await seedStorefront(fx));
	items = [];
	for (const price of [900, 100, 500]) items.push((await fx.storeItem({ title: `${word} ${price}`, type: "sticker", price })).id);
	api = createCaller({ sessionToken: await PlayerSessionsDB.create("telegram", platformId) } as any).telegram;
});
afterAll(() => fx.cleanup());

test("a pack is only sold to who saw that pack", async () => {
	const before = (await me()).user.coins;
	expect((await storePage((await me()).user)).next).toBe(0);
	expect((await api.store.buyGiroTier({ tierIndex: 0 })).ok).toBe(true);
	const after = (await me()).user.coins;
	expect(after).toBeLessThan(before);
	// the other tab still shows the first one
	expect(await api.store.buyGiroTier({ tierIndex: 0 })).toEqual({ ok: false, reason: "race" });
	expect((await me()).user.coins).toBe(after);
	expect((await storePage((await me()).user)).next).toBe(1);
});

test("the cards beside the pack are only pictures, and none is of an event", async () => {
	const { id: categoryId } = await fx.category();
	const { id: subcategoryId } = await fx.subcategory({ categoryId, name: `${word} event` });
	await db.update(categories).set({ eventStartsAt: new Date(Date.now() + 86_400_000), eventEndsAt: new Date(Date.now() + 2 * 86_400_000) }).where(eq(categories.id, categoryId));
	const [plain, event] = [(await fx.card({ name: `${word} plain` })).id, (await fx.card({ name: `${word} event`, subcategoryId })).id];
	const picture = (card: number) => `https://cdn.girae.io/cards/${word}-${card}.webp`;
	for (const card of [plain, event]) await db.update(cards).set({ imageUrl: picture(card) }).where(eq(cards.id, card));
	const seen = await StorefrontDB.randomPictures(1_000_000);
	expect([seen.includes(picture(plain)), seen.includes(picture(event))]).toEqual([true, false]);
	expect((await storePage((await me()).user)).hand.length).toBeLessThanOrEqual(4);
});

test("a legendary bought in this selection is marked", async () => {
	const bought = async () => (await storePage((await me()).user)).legendaries.filter((c) => c.bought).map((c) => c.id);
	expect(await bought()).toEqual([]);
	expect(await api.storefront.buy({ cardId: cardIds[0]! })).toEqual({ ok: true });
	expect(await bought()).toEqual([cardIds[0]!]);
});

test("the lists sort, search and show what is theirs", async () => {
	const [dear, cheap, middle] = items as [number, number, number];
	expect(await list(`q=${word}&ver=baratos`)).toEqual([cheap, middle, dear]);
	expect(await list(`q=${word}&ver=novos`)).toEqual([middle, cheap, dear]);
	expect(await list("ver=seus")).toEqual([]);
	expect((await api.store.buy({ itemId: dear })).ok).toBe(true);
	expect(await list("ver=seus")).toEqual([dear]);
	expect((await list(`q=${word}`))[0]).toBe(dear);
	// a search is for everything on sale
	expect(await list(`q=${word}&ver=seus`)).toHaveLength(3);
	const pageOf = async (query: string) => (await sectionPage(await me(), "stickers", new URL(`https://girae.io/?${query}&q=${word}`))).items.page;
	for (const odd of ["pagina=-1", "pagina=abc", "pagina=1.5", "ver=nada"]) expect(await pageOf(odd)).toBe(1);
	expect(await pageOf("pagina=1e99")).toBe(1000);
	expect((await sectionPage(await me(), "stickers", new URL("https://girae.io/"))).owned).toEqual(await VanitiesDB.getBoughtItemIds(id));
});
