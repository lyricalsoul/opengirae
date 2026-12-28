import { startLogin } from '$lib/server/player/oauth';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = (event) => startLogin(event);
