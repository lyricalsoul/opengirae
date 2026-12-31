import { savePhoto } from '#lib/server/player/photo.ts';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = (event) => savePhoto(event);
