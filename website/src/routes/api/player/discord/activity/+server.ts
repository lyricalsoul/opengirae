import { signInActivity } from '$lib/server/player/endpoints';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = (event) => signInActivity(event);
