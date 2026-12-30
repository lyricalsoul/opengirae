import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';

// the cards are 900 wide and up to 1.8 mb, and a page of the site shows 150 of them
const WIDTH = 360;
const AT_ONCE = 6;
const FOLDER = join(tmpdir(), 'girae-thumbs');
export const THUMB_FILE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.webp$/;

const making = new Map<string, Promise<Buffer | undefined>>();
let running = 0;
const queue: (() => void)[] = [];

async function inTurn<T>(work: () => Promise<T>): Promise<T> {
	if (running >= AT_ONCE) await new Promise<void>((go) => queue.push(go));
	else running++;
	try {
		return await work();
	} finally {
		// whoever waits takes this place, so the count stays
		const next = queue.shift();
		if (next) next();
		else running--;
	}
}

async function make(file: string): Promise<Buffer | undefined> {
	const res = await fetch(`https://cdn.girae.io/cards/${file}`, { signal: AbortSignal.timeout(15_000) });
	if (res.status === 404) return undefined;
	if (!res.ok) throw new Error(`the cdn answered ${res.status}`);
	const small = await sharp(await res.arrayBuffer()).resize(WIDTH, undefined, { withoutEnlargement: true }).webp({ quality: 80 }).toBuffer();
	// ponytail: nothing deletes these. all 26 thousand are about 500 mb, and a deploy starts over. add a limit if the disk gets small
	await mkdir(FOLDER, { recursive: true });
	const path = join(FOLDER, file);
	// renamed when it's whole, so nobody reads half of one
	await writeFile(`${path}.${process.pid}`, small);
	await rename(`${path}.${process.pid}`, path);
	return small;
}

// undefined: there is no such card picture. the name is checked by whoever calls, because it becomes a path
export async function thumb(file: string): Promise<Buffer | undefined> {
	const saved = await readFile(join(FOLDER, file)).catch(() => undefined);
	if (saved) return saved;
	let work = making.get(file);
	if (!work) {
		work = inTurn(() => make(file)).finally(() => making.delete(file));
		making.set(file, work);
	}
	return work;
}
