import { expect, test } from 'bun:test';
import { nameOf } from '../../landing/play/keys';

test('a name nobody can see becomes the number of the player', () => {
	const shown = (displayName: string) => nameOf({ id: 8097, displayName });
	for (const seen of ['duda', '😎', '.', '𝓣.', '愛']) expect(shown(seen)).toBe(seen);
	for (const unseen of ['', ' ', '\u034f\u034f', '\u200d \u200d', '\u3164', '\u2800']) expect(shown(unseen)).toBe('#8097');
});
