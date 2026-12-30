import { giveLiveTicket } from '#lib/server/player/live.ts';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = (event) => giveLiveTicket(event);
