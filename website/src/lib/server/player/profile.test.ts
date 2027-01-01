import { afterAll, beforeAll, expect, mock, test } from "bun:test";
import { sign } from "@tma.js/init-data-node";
import { eq, inArray } from "drizzle-orm";
import { TestFixtures } from "../../../../../packages/tests";
import { db } from "@girae/database/index";
import { PlayerSessionsDB } from "@girae/database/playerSessions";
import { CardsDB } from "@girae/database/cards";
import { users } from "@girae/database/schemas/users";
import { boughtItems, storeItems } from "@girae/database/schemas/vanities";
import { UsersDB } from "@girae/database/users";

const TOKEN = "test-token-not-a-real-secret";
mock.module("#lib/server/env.ts", () => ({ env: { TELEGRAM_TOKEN: TOKEN } }));
const { telegramInventoryRouter } = await import("../../trpc/routes/telegram/inventory");
const { telegramCardsRouter } = await import("../../trpc/routes/telegram/cards");
const { editorPage, profilePage, publicPage, settingsPage } = await import("./profile");

const fx = new TestFixtures();
const platformId = String(920_000_000_000 + Math.floor(Math.random() * 1e9));
const ctx = { tmaInitData: sign({ user: { id: Number(platformId), first_name: "Test" } } as never, TOKEN, new Date()) } as never;
const inventory = telegramInventoryRouter.createCaller(ctx);
const cards = telegramCardsRouter.createCaller(ctx);
let userId: number, collection: number, owned: number, missing: number;
const player = async () => ({ user: (await UsersDB.getUserById(userId))!, platform: "telegram" as const, platformId });
const editor = async (query = "") => editorPage(await player(), new URL(`https://girae.io/beta/perfil/editar${query}`));

beforeAll(async () => {
	userId = (await fx.user({ displayName: "Test Profile Page", platform: "telegram", platformId })).id;
	const categoryId = (await fx.category({ name: "Test Profile Page" })).id;
	collection = (await fx.subcategory({ categoryId, name: "Test Profile Collection" })).id;
	owned = (await fx.card({ name: "Test Profile Owned", subcategoryId: collection })).id;
	missing = (await fx.card({ name: "Test Profile Missing", subcategoryId: collection })).id;
	fx.onCleanup(async () => { await db.update(users).set({ favoriteCardId: null }).where(eq(users.id, userId)); });
	await CardsDB.addUserCard(userId, owned, 0);
});
afterAll(() => fx.cleanup());

test("the bio every player starts with is shown as none", async () => {
	expect(await profilePage(await player())).toMatchObject({ bio: "", favorites: { card: null, album: null, song: null } });
	await inventory.saveProfile({ bio: "Test bio" });
	expect((await profilePage(await player())).bio).toBe("Test bio");
	expect((await editor()).saved.bio).toBe("Test bio");
});

test("only a full collection is listed as completed", async () => {
	expect((await profilePage(await player())).completed).toEqual({ total: 0, rows: [] });
	await CardsDB.addUserCard(userId, missing, 0);
	expect((await profilePage(await player())).completed).toMatchObject({ total: 1, rows: [{ id: collection }] });
	await CardsDB.removeUserCards(userId, missing, 1);
});

test("the picker has every card they own, and one they don't can't be previewed or saved", async () => {
	expect(await cards.mine({ query: "Test Profile" })).toMatchObject({ total: 1, rows: [{ id: owned }] });
	await expect(inventory.render({ favoriteCardId: missing })).rejects.toThrow("not_owned");
	await expect(cards.setFavorite({ id: missing })).rejects.toThrow("not_owned");
	await cards.setFavorite({ id: owned });
	expect((await editor()).saved.card).toMatchObject({ id: owned, name: "Test Profile Owned" });
});

test("settings change one at a time", async () => {
	expect(await settingsPage(await player())).toMatchObject({ platforms: ["telegram"], isPrivate: false });
	await inventory.saveSettings({ isPrivate: true });
	await inventory.saveSettings({ language: "en" });
	expect((await player()).user).toMatchObject({ privacyMode: true, language: "en" });
	await inventory.saveSettings({ isPrivate: false });
	expect((await player()).user).toMatchObject({ privacyMode: false, language: "en" });
	await expect(inventory.saveSettings({ language: "xx" as never })).rejects.toThrow();
});

test("odd addresses open the first tab and page", async () => {
	for (const query of ["", "?ver=nada", "?ver=toString", "?pagina=-2", "?pagina=1e99"]) expect(await editor(query)).toMatchObject({ tab: "fundo", items: { rows: [], total: 0 } });
	expect((await editor("?ver=card-sticker")).tab).toBe("card-sticker");
});

test("the page keeps only what was changed, and only shows what they still own", async () => {
	const itemURL = "https://cdn.girae.io/test.png";
	const [sticker, background, notMine] = await db.insert(storeItems).values([
		{ title: "Test Page Sticker", description: "", type: "sticker" as const, price: 1, itemURL },
		{ title: "Test Page Background", description: "", type: "background" as const, price: 1, itemURL },
		{ title: "Test Page Not Mine", description: "", type: "sticker" as const, price: 1, itemURL },
	]).returning();
	fx.onCleanup(async () => { await db.delete(storeItems).where(inArray(storeItems.id, [sticker!.id, background!.id, notMine!.id])); });
	await db.insert(boughtItems).values([{ userId, itemId: sticker!.id }, { userId, itemId: background!.id }]);
	const at = (id: number | "card") => ({ id, on: "wall" as const, x: 50, y: 50, size: 30, turn: 5 });

	expect((await profilePage(await player())).look).toEqual({ color: "#FF94DB", font: "girae", background: null, stickers: [] });
	await inventory.savePage({ color: "#120e16", backgroundId: background!.id });
	await inventory.savePage({ font: "gotica", stickers: [at(sticker!.id), at("card")] });
	expect((await profilePage(await player())).look).toEqual({
		color: "#120e16", font: "gotica", background: { id: background!.id, url: itemURL },
		stickers: [{ ...at(sticker!.id), url: itemURL }, { ...at("card"), url: null }],
	});

	for (const bad of [{ stickers: [at(notMine!.id)] }, { stickers: [at(background!.id)] }, { backgroundId: sticker!.id }]) await expect(inventory.savePage(bad)).rejects.toThrow("not_owned");
	for (const bad of [{ stickers: [at("card"), at("card")] }, { stickers: [{ ...at("card"), size: 900 }] }, { stickers: [{ ...at("card"), x: Infinity }] }, { color: "red" }, { font: "arial" as never }]) await expect(inventory.savePage(bad)).rejects.toThrow();

	await db.delete(boughtItems).where(eq(boughtItems.userId, userId));
	expect((await profilePage(await player())).look).toMatchObject({ font: "gotica", background: null, stickers: [{ id: "card" }] });
	await inventory.savePage({ backgroundId: null, stickers: [] });
	expect((await editor()).saved).toMatchObject({ pageFont: "gotica", pageBackground: null, pageStickers: [] });
});

test("the editor's search looks only at the player's own items", async () => {
	const mark = `Test Search ${platformId}`;
	const made = await db.insert(storeItems).values(["Mine", "Not mine"].map((which) => ({ title: `${mark} ${which}`, description: "", price: 1, type: "sticker" as const, itemURL: "https://example.com/s.png" }))).returning();
	fx.onCleanup(async () => { await db.delete(storeItems).where(inArray(storeItems.id, made.map((m) => m.id))); });
	await db.insert(boughtItems).values({ userId, itemId: made[0]!.id });
	fx.onCleanup(async () => { await db.delete(boughtItems).where(inArray(boughtItems.itemId, made.map((m) => m.id))); });
	const found = await editor(`?ver=stickers&q=${encodeURIComponent(mark.toLowerCase())}`);
	expect(found.items.rows.map((r) => r.id)).toEqual([made[0]!.id]);
	expect((await editor("?ver=stickers&q=nothing-like-this")).items.total).toBe(0);
});

test("the @ has rules, one owner and a wait, and its page respects who wants to be private", async () => {
	const handle = `t${platformId.slice(-10)}`;
	for (const [typed, reason] of [["ab", "length"], ["a".repeat(21), "length"], ["josé", "letters"], ["a b c", "letters"], ["<script>", "letters"], ["gıraê", "letters"], ["Admin", "reserved"], ["girae_oficial", "reserved"], ["_mod_", "reserved"], ["___", "reserved"]] as const)
		expect(await inventory.saveHandle({ handle: typed })).toEqual({ ok: false, reason });
	expect(await publicPage(`@${handle}`)).toBeUndefined();

	expect(await inventory.saveHandle({ handle: ` @${handle.toUpperCase()} ` })).toEqual({ ok: true });
	const seen = (await publicPage(`@${handle.toUpperCase()}`))!;
	expect(seen).toMatchObject({ name: "Test Profile Page", handle });
	// this goes to anyone, so a new thing in it has to be put here on purpose
	expect(Object.keys(seen).sort()).toEqual(["face", "handle", "name", "shown"]);
	expect(Object.keys(seen.shown).sort()).toEqual(["bio", "completed", "count", "discoteca", "favorites", "look", "prestige", "reputation"]);

	expect(await inventory.saveHandle({ handle })).toEqual({ ok: true });
	expect(await inventory.saveHandle({ handle: `${handle}x` })).toMatchObject({ ok: false, reason: "too_soon" });
	const other = (await fx.user({ displayName: "Test Handle Other" })).id;
	expect(await UsersDB.setHandle(other, handle)).toEqual({ ok: false, reason: "taken" });
	const both = await Promise.all([UsersDB.setHandle(other, `${handle}y`), UsersDB.setHandle((await fx.user({ displayName: "Test Handle Third" })).id, `${handle}y`)]);
	expect(both.filter((r) => r.ok)).toHaveLength(1);

	await UsersDB.setPrivacyMode(userId, true);
	expect(await publicPage(handle)).toBeUndefined();
	await UsersDB.setPrivacyMode(userId, false);
	await UsersDB.setBanned(userId, true);
	expect(await publicPage(handle)).toBeUndefined();
	await UsersDB.setBanned(userId, false);
	await db.update(users).set({ handleChangedAt: new Date(Date.now() - 31 * 86_400_000) }).where(eq(users.id, userId));
	expect(await inventory.saveHandle({ handle: `${handle}x` })).toEqual({ ok: true });
	expect(await publicPage(handle)).toBeUndefined();
});

test("players from the bot say once that they are 18, before any page of the site", async () => {
	const { signedIn } = await import("./page");
	const token = await PlayerSessionsDB.create("telegram", platformId);
	const open = (asking?: boolean) => signedIn({ setHeaders() {}, params: {}, url: new URL("https://girae.io/beta/girar"), request: new Request("https://girae.io/beta/girar", { headers: { "x-player-session": token! } }), cookies: {} } as never, asking);
	await expect(open()).rejects.toMatchObject({ status: 303, location: "/beta/idade" });
	expect((await open(true)).player!.user.id).toBe(userId);
	await expect(inventory.confirmAdult({ adult: false } as never)).rejects.toThrow();
	await expect(open()).rejects.toMatchObject({ location: "/beta/idade" });
	await inventory.confirmAdult({ adult: true });
	expect((await open()).player!.user.id).toBe(userId);
	// web accounts said it when they signed up
	const { needsAge } = await import("./page");
	expect([needsAge({ platform: "web", user: { isAdult: false } } as never), needsAge({ platform: "discord", user: { isAdult: false } } as never)]).toEqual([false, true]);
});
