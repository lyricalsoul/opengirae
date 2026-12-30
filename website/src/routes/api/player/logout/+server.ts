import { signOut } from '#lib/server/player/endpoints.ts';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = (event) => signOut(event);
