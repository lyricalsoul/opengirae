import { expect, test } from 'bun:test';
import { ids } from './ids.ts';

test('only numbers go with an error, and never a text', () => {
	expect(ids({ room: 12, id: '45', cards: [1, 2], text: 'oi', message: '', mixed: [1, 'oi'], deep: { id: 1 }, accept: true, none: [], at: 'renan' })).toEqual({ room: '12', id: '45', cards: '1, 2' });
	for (const odd of [undefined, null, 'oi', 5]) expect(ids(odd)).toEqual({});
});
