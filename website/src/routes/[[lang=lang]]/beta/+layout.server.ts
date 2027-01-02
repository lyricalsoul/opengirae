import { NotificationsDB } from '@girae/database/notifications';
import { chatsOf } from '#lib/server/player/chat.ts';
import { readCredentials } from '#lib/server/player/request.ts';
import { resolvePlayer } from '#lib/server/player/resolve.ts';
import type { LayoutServerLoad } from './$types';

// the numbers on the bell and on the chat, on every page. `chats` is null while there is no chat, and `me` goes with the errors of the page
export const load: LayoutServerLoad = async (event) => {
	const player = await resolvePlayer(readCredentials(event));
	if (player.state !== 'ready') return { me: undefined, unread: 0, chats: null };
	const [unread, chats] = await Promise.all([NotificationsDB.countUnread(player.user.id), chatsOf(player.user.id)]);
	return { me: player.user.id, unread, chats };
};
