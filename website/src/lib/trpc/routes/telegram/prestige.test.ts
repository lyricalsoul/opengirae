import { afterAll, beforeAll, describe, expect, mock, test } from "bun:test";
import { sign } from "@tma.js/init-data-node";
import { eq } from "drizzle-orm";
import { TestFixtures, designId } from "../../../../../../packages/tests";
import { db } from "@girae/database/index";
import { subcategories } from "@girae/database/schemas/cards";
import { userProfiles, users } from "@girae/database/schemas/users";
import { SettingsDB } from "@girae/database/settings";
import { UsersDB } from "@girae/database/users";

const TOKEN = "test-token-not-a-real-secret";
mock.module("$env/dynamic/private", () => ({ env: { TELEGRAM_TOKEN: TOKEN } }));
const { telegramPrestigeRouter } = await import("./prestige");
const { telegramInventoryRouter } = await import("./inventory");

const failure = (p: Promise<unknown>) => p.then(() => undefined, (e: Error) => e.message);

describe("prestige on the mini app", () => {
	const fx = new TestFixtures();
	let enabled: boolean;
	const player = async (values: Partial<typeof users.$inferInsert>) => {
		const telegramId = 900_000_000_000 + Math.floor(Math.random() * 1e9);
		const { id } = await fx.user({ displayName: "Test Prestige App", platform: "telegram", platformId: String(telegramId) });
		await db.update(users).set(values).where(eq(users.id, id));
		const ctx = { tmaInitData: sign({ user: { id: telegramId, first_name: "Test" } } as any, TOKEN, new Date()) } as any;
		return { id, caller: telegramPrestigeRouter.createCaller(ctx), inventory: telegramInventoryRouter.createCaller(ctx) };
	};
	beforeAll(async () => {
		enabled = await SettingsDB.isPrestigeEnabled();
		await SettingsDB.setPrestigeEnabled(true);
	});
	afterAll(async () => {
		await SettingsDB.setPrestigeEnabled(enabled);
		await fx.cleanup();
	});

	test("buying shows up in the shop, and an old screen can't buy the next level", async () => {
		const { caller } = await player({ prestige: 13, maxDraws: 24 });
		expect(await caller.buy({ id: 'drawLimit', level: 0 })).toEqual({ ok: true, prestige: 9 });
		expect(await caller.buy({ id: 'drawLimit', level: 0 })).toEqual({ ok: false, reason: 'changed' });
		expect(await caller.shop()).toEqual({ prestige: 9, maxDraws: 30, levels: { drawRate: 0, drawLimit: 1, legendary: 0, rare: 0, boost: 0 }, designs: expect.any(Array), boosted: null });
	});

	test("the collection list leaves out what is never drawn", async () => {
		const { id: categoryId } = await fx.category();
		const tag = Bun.randomUUIDv7();
		const [drawn, secondary] = [await fx.subcategory({ categoryId, name: `Éclair ${tag}` }), await fx.subcategory({ categoryId, name: `Eclair B ${tag}` })];
		await db.update(subcategories).set({ isSecondary: true }).where(eq(subcategories.id, secondary.id));
		await fx.card({ name: `Test ${tag}`, subcategoryId: drawn.id });
		const { caller, id } = await player({ boostLevel: 1 });
		const { rows, total } = await caller.collections({ query: 'eclair' });
		expect(rows.filter((r) => r.name.includes(tag))).toMatchObject([{ id: drawn.id, cardCount: 1 }]);
		expect(total).toBeGreaterThan(0);
		await caller.setCollection({ id: drawn.id });
		expect((await caller.shop()).boosted?.id).toBe(drawn.id);
		expect(await failure(caller.setCollection({ id: secondary.id }))).toBe('not_drawable');
		await db.update(users).set({ boostedSubcategoryId: null }).where(eq(users.id, id));
	});

	test("a design can only be put on by who owns it, and taken off by anyone", async () => {
		const { caller, inventory, id } = await player({ prestige: 5 });
		const letreiro = await designId('letreiro_profile');
		const worn = async () => (await db.select().from(userProfiles).where(eq(userProfiles.userId, id)))[0]!.equipedProfileId;
		expect(await failure(inventory.save({ designId: letreiro }))).toBe('not_owned');
		expect(await caller.buyDesign({ id: await designId('indice_profile'), price: 3 })).toEqual({ ok: false, reason: 'not_found' });
		expect(await caller.buyDesign({ id: letreiro, price: 2 })).toEqual({ ok: false, reason: 'changed' });
		expect(await caller.buyDesign({ id: letreiro, price: 3 })).toEqual({ ok: true, prestige: 2, title: 'Letreiro' });
		expect((await caller.shop()).designs.map((d) => [d.title, d.price, d.owned])).toEqual([['Edgy', 5, false], ['Estrada', 5, false], ['Ausente', 4, false], ['Letreiro', 3, true], ['Frase', 3, false]]);
		expect(await worn()).toBe(letreiro);
		await inventory.save({ designId: null });
		expect(await worn()).toBeNull();
		await inventory.save({ designId: letreiro });
		// a tab from before the update still sends the theme
		await inventory.saveProfile({ bio: 'oi', theme: null } as never);
		await inventory.save({});
		expect(await worn()).toBe(letreiro);
		expect((await inventory.myItems({ type: 'profile' })).rows).toMatchObject([{ id: letreiro, theme: 'letreiro_profile' }]);
	});

	test("nothing works while it is off", async () => {
		const { caller, id } = await player({ prestige: 20 });
		await SettingsDB.setPrestigeEnabled(false);
		expect(await caller.enabled()).toBe(false);
		expect(await failure(caller.buy({ id: 'rare', level: 0 }))).toBe('FORBIDDEN');
		expect(await failure(caller.buyDesign({ id: await designId('letreiro_profile'), price: 3 }))).toBe('FORBIDDEN');
		await SettingsDB.setPrestigeEnabled(true);
		expect((await UsersDB.getUserById(id))!.prestige).toBe(20);
	});
});
