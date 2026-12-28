import { describeSession } from '$lib/server/player/endpoints';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = (event) => describeSession(event);
