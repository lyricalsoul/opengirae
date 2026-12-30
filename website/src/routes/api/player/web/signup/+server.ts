import { signUp } from '#lib/server/player/web/endpoints.ts';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = (event) => signUp(event);
