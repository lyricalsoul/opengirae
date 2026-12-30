import { leave } from '#lib/server/player/web/endpoints.ts';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = (event) => leave(event);
