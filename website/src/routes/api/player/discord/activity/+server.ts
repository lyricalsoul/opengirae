import { signInActivity } from '#lib/server/player/endpoints.ts';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = (event) => signInActivity(event);
