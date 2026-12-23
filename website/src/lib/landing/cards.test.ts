import { test, expect, describe } from 'bun:test';
import { existsSync } from 'node:fs';
import { drawCard, POOL, TOPICS, FACES } from './cards';

describe('landing cards', () => {
	test('every card the page can show has an image', () => {
		const ids = [...POOL.map((c) => c.id), ...TOPICS.flatMap((t) => t.cards.map((c) => c.id)), ...Object.keys(FACES)];
		const missing = ids.filter((id) => !existsSync(`${import.meta.dir}/cards/${id}.webp`));
		expect(missing).toEqual([]);
	});

	test('the bus only carries cards the lever can give', () => {
		const pool = new Set(POOL.map((c) => c.id));
		expect(Object.keys(FACES).filter((id) => !pool.has(Number(id)))).toEqual([]);
	});

	test('the lever uses the 100 / 25 / 5 weights', () => {
		const rarity = (roll: number) => drawCard(() => roll).rarity;
		expect(rarity(0)).toBe('Comum');
		expect(rarity(99.9 / 130)).toBe('Comum');
		expect(rarity(100.1 / 130)).toBe('Raro');
		expect(rarity(124.9 / 130)).toBe('Raro');
		expect(rarity(125.1 / 130)).toBe('Lendário');
		expect(rarity(0.999999)).toBe('Lendário');
	});
});
