import type { RequestEvent } from '@sveltejs/kit';
import sharp from 'sharp';
import { error } from '@girae/common/logger';
import { PHOTO } from '@girae/database/constants';
import { UsersDB } from '@girae/database/users';
import { readCredentials } from './request';
import { resolvePlayer } from './resolve';

// the page sends it already cut, so nothing honest gets near this. adapter-node refuses more than 512 kb by itself
const MAX_BYTES = 500_000;
const FORMATS = ['jpeg', 'png', 'webp'];

// made again from its pixels, so nothing else that was in the file is kept. undefined: not a photo from our page
export async function cleanPhoto(bytes: Uint8Array): Promise<Buffer | undefined> {
	try {
		const image = sharp(bytes, { limitInputPixels: (PHOTO.side * 2) ** 2 });
		const { format, width, height } = await image.metadata();
		if (!FORMATS.includes(format) || width !== height || width < PHOTO.minSide) return undefined;
		return await image.resize(PHOTO.side, PHOTO.side).webp({ quality: 85 }).toBuffer();
	} catch {
		return undefined;
	}
}

// only loaded when it's needed: it takes bun, and `vite dev` runs on node
const storage = () => import('@girae/common/utilities/storage');

// nobody shows it anymore by now, so a file that stays behind is only worth a line in the log
async function forget(url: string | null) {
	if (!url) return;
	await storage().then(({ deleteFile }) => deleteFile(url)).catch((e) => error('photo', `could not delete ${url}: ${e}`));
}

export async function savePhoto(event: Pick<RequestEvent, 'request' | 'cookies' | 'url'>): Promise<Response> {
	const player = await resolvePlayer(readCredentials(event));
	if (player.state !== 'ready') return new Response(null, { status: 401 });
	if (Number(event.request.headers.get('content-length') ?? 0) > MAX_BYTES) return new Response(null, { status: 413 });
	const photo = await cleanPhoto(new Uint8Array(await event.request.arrayBuffer()));
	if (!photo) return new Response(null, { status: 400 });
	if (!(await UsersDB.claimPhotoChange(player.user.id))) return new Response(null, { status: 429 });
	try {
		const { uploadBytes } = await storage();
		await forget(await UsersDB.setPhoto(player.user.id, await uploadBytes(photo, 'photos', 'webp', 'image/webp')));
		return new Response(null, { status: 204 });
	} catch (e) {
		error('photo', `could not save the photo of ${player.user.id}: ${e}`);
		return new Response(null, { status: 502 });
	}
}

// for staff
export async function removePhoto(userId: number): Promise<boolean> {
	const url = await UsersDB.setPhoto(userId, null);
	await forget(url);
	return url !== null;
}
