import { expect, mock, test } from 'bun:test';
import sharp from 'sharp';

mock.module('#lib/server/env.ts', () => ({ env: { TELEGRAM_TOKEN: 't' } }));
const { cleanPhoto, savePhoto } = await import('./photo');

const square = (side: number, height = side) => sharp({ create: { width: side, height, channels: 3, background: '#f08' } });

test('a photo is made again at one size, without what else was in the file', async () => {
	const clean = await cleanPhoto(await square(400).withExif({ IFD0: { Copyright: 'where i live' } }).jpeg().toBuffer());
	const { format, width, height, exif } = await sharp(clean).metadata();
	expect({ format, width, height, exif }).toEqual({ format: 'webp', width: 512, height: 512, exif: undefined });
});

test("anything our page wouldn't send is refused", async () => {
	const refused = [
		await square(100).png().toBuffer(), await square(400, 300).png().toBuffer(), await square(1100).png().toBuffer(), await square(400).gif().toBuffer(),
		Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="400" height="400"/>'), Buffer.from('<script>'), Buffer.alloc(0),
	];
	for (const bytes of refused) expect(await cleanPhoto(bytes)).toBeUndefined();
});

test('only who is signed in can send one', async () => {
	const url = new URL('https://girae.test/api/player/photo');
	const request = new Request(url, { method: 'POST', body: 'x', headers: { origin: 'https://evil.test' } });
	expect((await savePhoto({ url, request, cookies: { get: () => 'token' } as never })).status).toBe(401);
});
