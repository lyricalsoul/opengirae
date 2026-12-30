import { startLogin } from '#lib/server/player/oauth.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = (event) => startLogin(event);
