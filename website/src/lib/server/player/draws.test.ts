import { expect, test } from 'bun:test';
import { faceOf } from './draws';

test('the top bar only shows pictures from the hosts they are kept on', () => {
	for (const url of ['https://cdn.girae.io/avatars/1.webp', 'https://cdn.discordapp.com/avatars/1/a.png']) expect(faceOf(url)).toBe(url);
	for (const url of ['', 'javascript:alert(1)', 'http://cdn.girae.io/1.webp', 'https://cdn.girae.io.example.com/1.webp', 'https://example.com/1.webp']) expect(faceOf(url)).toBeNull();
});
