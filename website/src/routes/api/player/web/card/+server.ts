import { drawFirstCard } from '$lib/server/player/web/endpoints';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = (event) => drawFirstCard(event);
