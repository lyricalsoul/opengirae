import { test, expect, describe } from 'bun:test';
import { existsSync } from 'node:fs';
import { LOCALES } from '@girae/i18n';
import * as enCommands from '@girae/i18n/en/commands/index';
import * as enGuide from '@girae/i18n/en/guide/index';
import * as ptCommands from '@girae/i18n/pt/commands/index';
import * as ptGuide from '@girae/i18n/pt/guide/index';
import { guideSections, pieces } from './guide';
import { PREVIEWS, previewImage } from './preview';

const known = new Set(Object.values(ptCommands).flatMap((group) => Object.keys(group.commands)));

test('pieces finds commands, examples and bold, and leaves slashes inside words alone', () => {
	expect(pieces('@canalgirae: mande /girar, ou `/add 1:2`. **Oi** e/ou não.')).toEqual([
		{ kind: 'account', text: '@canalgirae' },
		{ kind: 'text', text: ': mande ' },
		{ kind: 'command', text: '/girar' },
		{ kind: 'text', text: ', ou ' },
		{ kind: 'code', text: '/add 1:2' },
		{ kind: 'text', text: '. ' },
		{ kind: 'bold', text: 'Oi' },
		{ kind: 'text', text: ' e/ou não.' }
	]);
});

for (const [locale, guide, commands] of [
	['pt', ptGuide, ptCommands],
	['en', enGuide, enCommands]
] as const) {
	describe(`guide in ${locale}`, () => {
		const sections = guideSections(guide, locale, { market: true, prestige: true });

		test('shows every section, with the numbers filled in', () => {
			expect(sections.map((s): string => s.id).sort()).toEqual(Object.keys(guide).sort());
			expect(JSON.stringify(sections)).not.toMatch(/\{\w+\}/);
			expect(sections.find((s) => s.id === 'draw')!.before[1]).toContain('24');
			expect(sections.find((s) => s.id === 'wanted')!.before[0]).toContain(locale === 'pt' ? '100.000' : '100,000');
		});

		test('leaves the trade market out while it is closed', () => {
			const closed = guideSections(guide, locale, { market: false, prestige: false });
			const tabs = (all: typeof closed) => all.find((s) => s.id === 'app')!.tabs.map((t) => t.command);
			expect(closed.some((s) => s.id === 'market')).toBe(false);
			expect(JSON.stringify(closed)).not.toContain('/trocas');
			expect(tabs(closed)).toContain('leilao');
			expect(tabs(closed)).not.toContain('trocas');
			expect(tabs(sections)).toContain('trocas');
			expect(tabs(sections)).not.toContain('leilao');
		});

		test('only mentions commands that exist', () => {
			const { start: _, ...rest } = guide;
			const mentioned = [
				...sections.flatMap((s) => s.tabs.map((t) => t.command)),
				...[...JSON.stringify(rest).matchAll(/(?<![\p{L}\d/])\/([a-z]+)/gu)].map((m) => m[1]!)
			];
			expect(mentioned.length).toBeGreaterThan(20);
			expect(mentioned.filter((name) => !known.has(name))).toEqual([]);
			expect(Object.keys(commands)).toEqual(Object.keys(ptCommands));
		});
	});
}

// whatsapp is said to drop images over 300 KB
test('every preview image exists as a 1200x630 jpeg under 300 KB', async () => {
	for (const name of PREVIEWS) {
		for (const locale of LOCALES) {
			const path = `${import.meta.dir}/../../static${previewImage(name, locale)}`;
			expect(existsSync(path), path).toBe(true);
			const bytes = new Uint8Array(await Bun.file(path).arrayBuffer());
			expect(bytes.length).toBeLessThan(300_000);
			expect(jpegSize(bytes)).toEqual([1200, 630]);
		}
	}
});

function jpegSize(bytes: Uint8Array) {
	const view = new DataView(bytes.buffer);
	let at = 2;
	while (![0xc0, 0xc1, 0xc2].includes(bytes[at + 1]!)) at += 2 + view.getUint16(at + 2);
	return [view.getUint16(at + 7), view.getUint16(at + 5)];
}
