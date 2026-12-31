import { test, expect, describe } from 'bun:test';
import { existsSync } from 'node:fs';
import * as en from '@girae/i18n/en/site/index';
import * as pt from '@girae/i18n/pt/site/index';
import { drawCard, POOL, TOPICS, FACES } from './cards';
import boxes from './lettering/boxes.json';
import { slug } from './slug';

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

for (const [locale, { landing, commandsPage, guidePage, account }] of Object.entries({ pt, en })) {
	describe(`texts in ${locale}`, () => {
		test('every topic and profile has its text', () => {
			expect(landing.topics).toHaveLength(TOPICS.length);
			expect(landing.profile.pictures).toHaveLength(5);
		});
		test('every drawn text has a drawing (if not, run website/scripts/lettering.py)', () => {
			const { hero, captivity, trade, profile, end, cardsOf, topics } = landing;
			const drawn = [...[hero, captivity, trade, profile, end, commandsPage, guidePage, account.create, account.enter, account.check, account.name, account.handle, account.photo, account.ready, account.pending, account.rejected].map((t) => t.heading), cardsOf, ...topics.map((t) => t.word)];
			const missing = drawn.filter((text) => !(slug(text) in boxes) || !existsSync(`${import.meta.dir}/lettering/${slug(text)}.svg`));
			expect(missing).toEqual([]);
		});
	});
}
