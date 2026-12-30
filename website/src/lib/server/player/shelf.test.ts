import { afterAll, beforeAll, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { TestFixtures } from "../../../../../packages/tests";
import { db } from "@girae/database/index";
import { CardsDB } from "@girae/database/cards";
import { FoldersDB } from "@girae/database/folders";
import { cards, categories } from "@girae/database/schemas/cards";
import { UsersDB } from "@girae/database/users";
import { parseKey, thumbOf } from "../../landing/play/keys";
import { cardsPage, collectionPage, folderPage, itemPage } from "./shelf";

const fx = new TestFixtures();
const ids: number[] = [];
let categoryId: number, collection: number;
let me: NonNullable<Awaited<ReturnType<typeof UsersDB.getUserById>>>, other: typeof me;
const at = (query = "") => new URL(`https://girae.io/beta/cards${query}`);
const picture = (n: number) => `https://cdn.girae.io/cards/00000000-0000-7000-8000-00000000000${n}.webp`;
const collectionOf = (query = "") => collectionPage(me, { kind: "cards", id: collection }, at(query));

beforeAll(async () => {
	me = (await UsersDB.getUserById((await fx.user({ displayName: "Test Shelf" })).id))!;
	other = (await UsersDB.getUserById((await fx.user({ displayName: "Test Shelf Other" })).id))!;
	categoryId = (await fx.category({ name: "Test Shelf" })).id;
	collection = (await fx.subcategory({ categoryId, name: "Test Shelf Collection" })).id;
	for (const n of [1, 2, 3]) {
		const { id } = await fx.card({ name: `Test Shelf ${n}`, subcategoryId: collection });
		await db.update(cards).set({ imageUrl: picture(n) }).where(eq(cards.id, id));
		ids.push(id);
	}
	await CardsDB.addUserCard(me.id, ids[2]!, 0);
	await CardsDB.addUserCard(me.id, ids[2]!, 1);
});
afterAll(() => fx.cleanup());

test("a collection has the player's cards first, and a missing one without its picture", async () => {
	const page = (await collectionOf())!;
	expect(page).toMatchObject({ owned: 1, total: 3, category: { key: String(categoryId) } });
	expect(page.items.rows.map((i) => [i.name, i.count, i.imageUrl])).toEqual([["Test Shelf 3", 2, picture(3)], ["Test Shelf 1", 0, null], ["Test Shelf 2", 0, null]]);
	expect((await collectionOf("?faltam=1"))!.items).toMatchObject({ total: 2, rows: [{ count: 0 }, { count: 0 }] });
});

test("the wall says how far each collection is, and moves a full one", async () => {
	const wall = async (query: string) => {
		const page = await cardsPage(me, at(`?categoria=${categoryId}${query}`));
		return page.show === "collections" ? page.collections : undefined;
	};
	expect(await wall("")).toMatchObject({ total: 1, rows: [{ owned: 1, total: 3, cards: [{ owned: true }, { owned: false, imageUrl: null }, { owned: false, imageUrl: null }] }] });
	expect(await wall("&completas=1")).toMatchObject({ total: 0 });
	for (const id of ids.slice(0, 2)) await CardsDB.addUserCard(me.id, id, 0);
	expect(await wall("&completas=1")).toMatchObject({ total: 1 });
	expect(await wall("")).toMatchObject({ total: 0 });
	for (const id of ids.slice(0, 2)) await CardsDB.removeUserCards(me.id, id, 1);
});

test("each list is in the order that was asked, and a search has its own", async () => {
	await CardsDB.addToWishlist(me.id, ids[0]!);
	await CardsDB.addToWishlist(me.id, ids[1]!);
	const second = (await fx.subcategory({ categoryId, name: "Test Shelf Another" })).id;
	await fx.card({ name: "Test Shelf 4", subcategoryId: second });
	const names = async (query: string) => {
		const page = await cardsPage(me, at(`?categoria=${categoryId}${query}`));
		return page.show === "items" ? page.items.rows.map((r) => r.name) : page.show === "collections" ? page.collections.rows.map((r) => r.name) : [];
	};
	const [far, near] = ["Test Shelf Another", "Test Shelf Collection"];
	// 1 of 3 is more complete, and 0 of 1 has less missing
	for (const [query, expected] of [["", [near, far]], ["&ordem=falta", [far, near]], ["&ordem=nome", [far, near]], ["&ordem=novas", [far, near]], ["&ordem=raridade", [near, far]], ["&ordem=constructor", [near, far]]] as const)
		expect(await names(query)).toEqual([...expected]);
	expect(await names("&ver=desejos&ordem=novas")).toEqual(["Test Shelf 2", "Test Shelf 1"]);
	expect(await names("&ver=desejos&ordem=nome")).toEqual(["Test Shelf 1", "Test Shelf 2"]);
	expect(await names("&ver=repetidos&ordem=raridade")).toEqual(["Test Shelf 3"]);
	expect((await cardsPage(me, at("?q=Test&ordem=nome"))).sorts).toEqual([]);
});

test("odd addresses are read as the first page", async () => {
	for (const query of ["?pagina=-3", "?pagina=abc", "?pagina=1e99", "?categoria=drop", "?ver=nada"]) expect((await cardsPage(me, at(query))).show).toBe("collections");
	const search = await cardsPage(me, at("?q=Test%20Shelf%203"));
	expect(search).toMatchObject({ show: "items", items: { total: 1, rows: [{ id: ids[2], count: 2 }] } });
});

test("a card says which of the player's folders have it, and nobody opens another player's folder", async () => {
	const made = await FoldersDB.create(me.id, { name: "Test Shelf Folder", kind: "cards" });
	if (!made.ok) throw new Error(made.reason);
	await FoldersDB.addItems(me.id, made.folder.id, [ids[0]!]);
	expect((await itemPage(me, { kind: "cards", id: ids[0]! }))!.folders).toEqual([{ id: made.folder.id, name: "Test Shelf Folder", has: true }]);
	expect((await itemPage(me, { kind: "cards", id: ids[1]! }))!.folders[0]!.has).toBe(false);
	// ids of albums and cards repeat
	expect(await FoldersDB.idsWith(me.id, "discoteca", ids[0]!)).toEqual([]);
	expect((await folderPage(me, made.folder.id))!.items).toMatchObject([{ id: ids[0], count: 0 }]);
	expect(await folderPage(other, made.folder.id)).toBeUndefined();
	await FoldersDB.remove(me.id, made.folder.id);
});

test("nothing of an event that hasn't been announced", async () => {
	await db.update(categories).set({ eventVisibleFrom: new Date(Date.now() + 3_600_000) }).where(eq(categories.id, categoryId));
	try {
		expect(await collectionOf()).toBeUndefined();
		expect(await itemPage(me, { kind: "cards", id: ids[0]! })).toBeUndefined();
		expect(await cardsPage(me, at("?q=Test%20Shelf"))).toMatchObject({ collections: [], items: { total: 0 } });
		expect(await CardsDB.getCollectionPeeks(me.id, [collection], 5, 5)).toEqual([]);
	} finally {
		await db.update(categories).set({ eventVisibleFrom: null }).where(eq(categories.id, categoryId));
	}
});

test("addresses and small pictures", () => {
	expect(parseKey("344")).toEqual({ kind: "cards", id: 344 });
	expect(parseKey("d12")).toEqual({ kind: "discoteca", id: 12 });
	for (const key of ["0", "d", "x1", "-1", "1.5", "99999999999", ""]) expect(parseKey(key)).toBeUndefined();
	expect(thumbOf(picture(1))).toBe("/api/thumb/00000000-0000-7000-8000-000000000001.webp");
	expect(thumbOf("https://is1-ssl.mzstatic.com/image/thumb/a.jpg/1000x1000bb.jpg")).toBe("https://is1-ssl.mzstatic.com/image/thumb/a.jpg/360x360bb.jpg");
	for (const url of ["https://cdn.girae.io/cards/00000000-0000-7000-8000-000000000001.mp4", "https://evil.example/cards/00000000-0000-7000-8000-000000000001.webp"]) expect(thumbOf(url)).toBe(url);
});
