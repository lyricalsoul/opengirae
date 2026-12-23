import { test, expect, describe } from 'bun:test';
import * as en from '@girae/i18n/en/commands/index';
import * as pt from '@girae/i18n/pt/commands/index';
import { commandGroups, searchCommands, splitFields, splitUsage } from './commands';

const names = (query: string, texts: Parameters<typeof commandGroups>[0] = pt) => searchCommands(commandGroups(texts), query).flatMap((group) => group.commands.map((c) => c.name));

describe('searchCommands', () => {
	test('an empty search returns every group', () => {
		expect(searchCommands(commandGroups(pt), '  ').length).toBeGreaterThan(5);
	});
	test('ignores accents and case', () => {
		expect(names('LEILAO')).toContain('leilao');
		expect(names('reputacao')).toContain('rep');
	});
	test('finds a command by its other names and subcommands', () => {
		expect(names('wishlist')).toContain('wish');
		expect(names('/profile emo')).toEqual(['profile']);
	});
	test('searches the language on screen', () => {
		expect(names('draw', en)).toContain('girar');
		expect(names('auction', en)).toEqual(['leilao']);
		expect(names('auction')).toEqual([]);
	});
	test('leaves out groups with nothing to show', () => {
		expect(searchCommands(commandGroups(pt), 'zzzz')).toEqual([]);
	});
});

describe('splitUsage', () => {
	test('separates the command, what to fill in and the note', () => {
		expect(splitUsage('/strade <a> <b> (em resposta ao usuário)')).toEqual({ command: '/strade', fields: '<a> <b>', note: 'em resposta ao usuário' });
		expect(splitUsage('/daily')).toEqual({ command: '/daily', fields: '', note: '' });
	});
});

describe('splitFields', () => {
	test('tells required from optional', () => {
		expect(splitFields('<a b> [c]')).toEqual([{ text: '<a b>', optional: false }, { text: '[c]', optional: true }]);
	});
	test('the outer brackets decide when they are nested', () => {
		expect(splitFields('[<ID> | criar <card>]')).toEqual([{ text: '[<ID> | criar <card>]', optional: true }]);
	});
	test('bare words keep their place', () => {
		expect(splitFields('@usuário')).toEqual([{ text: '@usuário', optional: false }]);
		expect(splitFields('<ID> [ID2] ...').map((f) => f.optional)).toEqual([false, true, true]);
		expect(splitFields('')).toEqual([]);
	});
});
