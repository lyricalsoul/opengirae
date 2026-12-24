import { afterAll, beforeAll, describe, expect, mock, test } from "bun:test";
import { sign } from "@tma.js/init-data-node";
import { eq, inArray } from "drizzle-orm";
import { TestFixtures } from "../../../../../../packages/tests";
import { db } from "@girae/database/index";
import { folders } from "@girae/database/schemas/folders";
import { users } from "@girae/database/schemas/users";

const TOKEN = "test-token-not-a-real-secret";
mock.module("$env/dynamic/private", () => ({ env: { TELEGRAM_TOKEN: TOKEN } }));
const { telegramFoldersRouter } = await import("./folders");

describe("pastas on the mini app", () => {
	const fx = new TestFixtures();
	const player = async (name: string) => {
		const telegramId = 900_000_000_000 + Math.floor(Math.random() * 1e9);
		const { id } = await fx.user({ displayName: name, platform: "telegram", platformId: String(telegramId) });
		return { id, caller: telegramFoldersRouter.createCaller({ tmaInitData: sign({ user: { id: telegramId, first_name: "Test" } } as any, TOKEN, new Date()) } as any) };
	};
	let ana: Awaited<ReturnType<typeof player>>, bia: typeof ana, a: number, b: number, entry: number;

	beforeAll(async () => {
		[ana, bia] = [await player("Test Folder Ana"), await player("Test Folder Bia")];
		[a, b] = [(await fx.card({ name: "Test Folder A" })).id, (await fx.card({ name: "Test Folder B" })).id];
		entry = (await fx.discotecaEntry({ type: "album" })).id;
		fx.onCleanup(async () => { await db.delete(folders).where(inArray(folders.userId, [ana.id, bia.id])); });
	});
	afterAll(() => fx.cleanup());

	const make = async (name: string, kind: 'cards' | 'discoteca' = 'cards') => {
		const made = await ana.caller.create({ name, kind, text: '' });
		if (!made.ok) throw new Error(made.reason);
		return made.id;
	};

	test("the name follows the same rules as in the chat", async () => {
		const id = await make('  meus   cards ');
		expect((await ana.caller.get({ id })).name).toBe('meus cards');
		expect(await ana.caller.create({ name: 'Meus Cards', kind: 'cards', text: '' })).toEqual({ ok: false, reason: 'name_taken' });
		expect(await ana.caller.create({ name: '12', kind: 'cards', text: '' })).toEqual({ ok: false, reason: 'reserved' });
		expect(await ana.caller.update({ id, name: ' ' })).toEqual({ ok: false, reason: 'length' });
	});

	test("items keep the player's order, and albums say they are albums", async () => {
		const id = await make('ordem');
		await ana.caller.add({ id, ids: [a, b] });
		await ana.caller.reorder({ id, ids: [b, a] });
		expect((await ana.caller.get({ id })).items.map((i) => i.id)).toEqual([b, a]);
		await ana.caller.take({ id, ids: [b] });
		expect((await ana.caller.get({ id })).items.map((i) => i.id)).toEqual([a]);

		const disco = await make('disco', 'discoteca');
		await ana.caller.add({ id: disco, ids: [entry] });
		expect((await ana.caller.get({ id: disco })).items).toMatchObject([{ id: entry, type: 'album' }]);
	});

	test("colors come in pairs of real colors, and can be taken off", async () => {
		const id = await make('cores');
		await ana.caller.update({ id, colors: { dark: '#0b2545', light: '#f5ead0' } });
		expect((await ana.caller.get({ id })).colors).toEqual({ dark: '#0b2545', light: '#f5ead0' });
		await ana.caller.update({ id, text: 'oi' });
		expect((await ana.caller.get({ id })).colors).not.toBeNull();
		await ana.caller.update({ id, colors: null });
		expect((await ana.caller.get({ id })).colors).toBeNull();
		expect(ana.caller.update({ id, colors: { dark: 'red', light: '#ffffff' } })).rejects.toThrow();
	});

	test("others can look, unless it's private, and never change it", async () => {
		const id = await make('minha');
		await ana.caller.add({ id, ids: [a] });
		expect(await bia.caller.get({ id })).toMatchObject({ isMine: false, name: 'minha' });
		expect((await bia.caller.list({ targetUserId: ana.id })).length).toBeGreaterThan(0);
		expect(await bia.caller.update({ id, name: 'dela' })).toEqual({ ok: false, reason: 'not_found' });
		expect(await bia.caller.add({ id, ids: [b] })).toEqual({ ok: false, reason: 'not_found' });
		expect(await bia.caller.take({ id, ids: [a] })).toEqual([]);
		expect(await bia.caller.remove({ id })).toBe(false);
		expect(bia.caller.preview({ id, colors: null })).rejects.toThrow('FORBIDDEN');

		await db.update(users).set({ privacyMode: true }).where(eq(users.id, ana.id));
		expect(bia.caller.get({ id })).rejects.toThrow('FORBIDDEN');
		expect(bia.caller.list({ targetUserId: ana.id })).rejects.toThrow('FORBIDDEN');
		expect(await ana.caller.get({ id })).toMatchObject({ isMine: true });
		await db.update(users).set({ privacyMode: false }).where(eq(users.id, ana.id));
	});
});
