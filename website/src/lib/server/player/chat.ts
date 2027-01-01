import { CardsDB } from '@girae/database/cards';
import { ChatDB } from '@girae/database/chat';
import { SettingsDB } from '@girae/database/settings';
import { TradeBrowseDB } from '@girae/database/tradeBrowse';
import { env } from '../env';
import type { Player } from './resolve';

// what /beta/bate-papo shows. messages are sent through the live service

type User = Player['user'];
const PAGE = 30;

// how many new messages there are in conversations. null: there is no chat
export const chatsOf = (userId: number) => (env.LIVE_URL ? ChatDB.countNew(userId) : null);

// null: not a room this player can read
export async function readRoom(userId: number, room: number, before?: number) {
	const page = await ChatDB.messages(userId, room, { before, limit: PAGE });
	if (!page) return null;
	const wanted = [...new Set(page.messages.flatMap((m) => m.wants.map((c) => c.id)))];
	const [about, mine] = await Promise.all([ChatDB.about(userId, room), CardsDB.getOwnedCardQuantities(userId, wanted)]);
	const offerId = about && !about.asking && (await SettingsDB.isTradeMarketEnabled()) ? await TradeBrowseDB.waitingBetween(userId, about.other.id) : null;
	const offer = offerId ? await TradeBrowseDB.getOffer(userId, offerId) : null;
	return { ...page, about, mine, offer: offer && { id: offer.id, box: offer.box, mine: offer.mine, theirs: offer.theirs } };
}
export type OpenRoom = NonNullable<Awaited<ReturnType<typeof readRoom>>>;

export const conversationsOf = (userId: number, asking: boolean, offset = 0) => ChatDB.conversations(userId, { asking, offset, limit: PAGE });
export type Conversations = Awaited<ReturnType<typeof conversationsOf>>;

export async function chatPage({ id }: User, open: number | undefined) {
	if ((await chatsOf(id)) === null) return null;
	const [found, trades, asking, talks, room] = await Promise.all([ChatDB.rooms(), SettingsDB.isTradeMarketEnabled(), conversationsOf(id, true), conversationsOf(id, false), open ? readRoom(id, open) : null]);
	const samples = await CardsDB.getSampleCards('category', found.flatMap((r) => r.categoryId ?? []), 3);
	// a few cards are videos
	const pictures = samples.filter((s) => !s.imageUrl.endsWith('.mp4'));
	// the same colors as in girar, where events come first and don't count
	const plain = found.filter((r) => r.categoryId && !r.isEvent);
	const rooms = found.map((r) => ({
		id: r.id, name: r.name, categoryId: r.categoryId, hue: r.categoryId ? plain.indexOf(r) : null,
		art: (r.categoryId ? pictures.find((s) => s.groupId === r.categoryId) : pictures.at(1))?.imageUrl ?? null,
	}));
	return { me: id, rooms, trades, asking, talks, openId: open, room };
}
export type ChatPage = NonNullable<Awaited<ReturnType<typeof chatPage>>>;
