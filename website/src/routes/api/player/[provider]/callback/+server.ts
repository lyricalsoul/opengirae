import { finishLogin } from '#lib/server/player/oauth.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = (event) => finishLogin(event);
