import { NotificationsDB } from '@girae/database/notifications';
import { readCredentials } from '#lib/server/player/request.ts';
import { resolvePlayer } from '#lib/server/player/resolve.ts';
import type { LayoutServerLoad } from './$types';

// the number on the bell, on every page
export const load: LayoutServerLoad = async (event) => {
	const player = await resolvePlayer(readCredentials(event));
	return { unread: player.state === 'ready' ? await NotificationsDB.countUnread(player.user.id) : 0 };
};
