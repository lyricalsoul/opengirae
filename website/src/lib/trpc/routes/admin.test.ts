import { test, expect, describe, beforeAll, afterAll } from 'bun:test';
import { TestFixtures } from '../../../../../packages/tests';
import { deleteById } from '../../../../../packages/tests/cascadeDelete';
import { CardsDB } from '@girae/database/cards';
import { categoriesRouter } from './categories';
import { eventsRouter } from './events';
import { itemsRouter } from './items';
import { promoCodesRouter } from './promoCodes';

const ctx = { session: { id: 'test' } } as any;

describe('admin routes', () => {
	const fx = new TestFixtures();
	let categoryId: number, subcategoryId: number;

	beforeAll(async () => {
		categoryId = (await fx.category()).id;
		subcategoryId = (await fx.subcategory({ categoryId, name: `Test Admin Routes ${Date.now()}` })).id;
	});
	afterAll(() => fx.cleanup());

	test('an image or emoji can be cleared', async () => {
		const caller = categoriesRouter.createCaller(ctx);
		await caller.updateSubcategory({ id: subcategoryId, imageUrl: 'https://example.com/a.png', emoji: '🎵' });
		await caller.updateSubcategory({ id: subcategoryId, imageUrl: null, emoji: null });
		expect(await CardsDB.getSubcategory(subcategoryId)).toMatchObject({ imageUrl: null, emoji: null });

		await caller.updateCategory({ id: categoryId, drawImageUrl: 'https://example.com/a.png' });
		expect((await caller.updateCategory({ id: categoryId, drawImageUrl: null }))?.drawImageUrl).toBeNull();
	});

	test('an event is created, changed and refused with a reason', async () => {
		const caller = eventsRouter.createCaller(ctx);
		const input = { name: `Test Event ${Date.now()}`, emoji: '🎆', drawImageUrl: null, startsAt: '2090-12-30T03:00:00Z' as any, endsAt: '2091-01-07T02:59:00Z' as any };
		const made = await caller.create(input);
		if (!made.ok) throw new Error(made.reason);
		fx.onCleanup(async () => { await deleteById('categories', made.id); });
		expect(await caller.create(input)).toEqual({ ok: false, reason: 'name' });
		expect(await caller.update({ id: made.id, endsAt: '2090-12-29T03:00:00Z' as any })).toEqual({ ok: false, reason: 'dates' });
		expect(await caller.update({ id: made.id, emoji: '🎇' })).toEqual({ ok: true });
		expect(await caller.get({ id: made.id })).toMatchObject({ emoji: '🎇', name: input.name, collections: [] });
		await expect(caller.create({ ...input, drawImageUrl: 'javascript:alert(1)' })).rejects.toThrow();
		await expect(eventsRouter.createCaller({} as any).list()).rejects.toThrow();
	});

	test('rejects prices and rewards that make no sense', async () => {
		const items = itemsRouter.createCaller(ctx);
		await expect(items.update({ id: 0, price: -1 })).rejects.toThrow();
		await expect(items.update({ id: 0, price: 1.5 })).rejects.toThrow();

		const promo = promoCodesRouter.createCaller(ctx);
		const expiresAt = new Date(Date.now() + 60_000).toISOString();
		await expect(promo.create({ rewards: { coins: -5 }, expiresAt })).rejects.toThrow();
		await expect(promo.create({ rewards: {}, expiresAt })).rejects.toThrow();
		await expect(promo.create({ rewards: { coins: 5 }, expiresAt: 'soon' })).rejects.toThrow();
	});
});
