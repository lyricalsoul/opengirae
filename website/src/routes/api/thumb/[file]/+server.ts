import { warn } from '@girae/common/logger';
import { THUMB_FILE, thumb } from '#lib/server/thumbs.ts';
import type { RequestHandler } from './$types';

// a card picture never changes: a new one gets a new name. ending in .webp is what makes cloudflare keep it
export const GET: RequestHandler = async ({ params }) => {
	if (!THUMB_FILE.test(params.file)) return new Response('Not found', { status: 404 });
	try {
		const picture = await thumb(params.file);
		if (!picture) return new Response('Not found', { status: 404 });
		return new Response(new Uint8Array(picture), { headers: { 'content-type': 'image/webp', 'cache-control': 'public, max-age=31536000, immutable' } });
	} catch (e) {
		warn('thumb', `${params.file} failed: ${e instanceof Error ? e.message : e}`);
		// the original is heavy, but it's there
		return new Response(null, { status: 302, headers: { location: `https://cdn.girae.io/cards/${params.file}`, 'cache-control': 'no-store' } });
	}
};
