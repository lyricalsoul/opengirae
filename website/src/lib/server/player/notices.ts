import { fill, type Locale } from '@girae/i18n';
import en from '@girae/i18n/en/site/notices';
import pt from '@girae/i18n/pt/site/notices';
import { AuctionsDB } from '@girae/database/auctions';
import { CardsDB } from '@girae/database/cards';
import { DiscotecaDB } from '@girae/database/discoteca';
import { NotificationsDB, type Notice, type SavedNotice } from '@girae/database/notifications';
import { PrestigeDB } from '@girae/database/prestige';
import { MessagesDB } from '@girae/database/reports';
import { SettingsDB } from '@girae/database/settings';
import { TradeMarketDB } from '@girae/database/tradeMarket';
import { UsersDB } from '@girae/database/users';
import { HTML_LANG, localized } from '../../i18n';
import { keyOf } from '../../landing/play/keys';
import { faceOf } from './draws';
import type { Player } from './resolve';

// what /beta/notificacoes shows. a notice only has ids and numbers, and here it gets names, pictures and the reader's language

export const NOTICES_PER_PAGE = 20;
const TEXTS = { pt, en };

type Shown = { id: number; name: string; imageUrl: string | null; square: boolean };
type Link = { href: string; text: string; strong: boolean };
export type NoticeRow = {
	id: number; isNew: boolean; ago: string; at: string; title: string; body: string[];
	picture?: Shown; href?: string; link?: Link;
	// a question waiting for an answer. `confirm`: what is said before accepting
	ask?: { confirm?: string };
	// what someone wrote with a gift
	message?: { id: number; text: string; reported: boolean; by: string };
	// who gave something, or thanked for it
	from?: { name: string; face: string | null; href?: string };
	// a gift, that can be thanked for once
	gift?: { thanked: boolean };
	// who was reported and can still be blocked
	block?: number;
};

const STEPS = [[60, 'hour'], [24, 'day'], [30, 'month']] as const;

function agoOf(at: Date, locale: Locale): string {
	let amount = Math.floor((Date.now() - at.getTime()) / 60_000);
	if (amount < 1) return TEXTS[locale].now;
	let unit: Intl.RelativeTimeFormatUnit = 'minute';
	for (const [size, next] of STEPS) {
		if (amount < size) break;
		amount = Math.floor(amount / size);
		unit = next;
	}
	return new Intl.RelativeTimeFormat(HTML_LANG[locale], { numeric: 'auto' }).format(-amount, unit);
}

const uniq = (ids: (number | undefined | null)[]) => [...new Set(ids.filter((id) => id != null))];
const pick = (notices: Notice[], field: string) => uniq(notices.map((n) => (n as unknown as Record<string, number | undefined>)[field]));

// everything the page needs, asked once for all of them
async function look(userId: number, notices: Notice[]) {
	const offers = await TradeMarketDB.getOfferItems(pick(notices, 'offerId'));
	const asks = notices.flatMap((n) => (n.kind === 'ascendAsk' ? [n.ascensionId] : []));
	const [cards, entries, players, collections, active, prestige, unanswered, messages, visible] = await Promise.all([
		CardsDB.getCardsByIds(uniq([...pick(notices, 'cardId'), ...offers.map((o) => o.cardId)])),
		DiscotecaDB.getEntriesByIds(uniq([...pick(notices, 'entryId'), ...offers.map((o) => o.entryId)])),
		UsersDB.getUsersByIds(pick(notices, 'by')),
		Promise.all(pick(notices, 'subcategoryId').map((id) => CardsDB.getSubcategory(id))),
		AuctionsDB.getActiveAmong(pick(notices, 'auctionId')),
		SettingsDB.isPrestigeEnabled(),
		PrestigeDB.getUnanswered(userId, asks),
		MessagesDB.received(userId, pick(notices, 'messageId')),
		UsersDB.getVisibleAmong(userId, pick(notices, 'by')),
	]);
	const card = (id: number | null | undefined): Shown | undefined => {
		const found = cards.find((c) => c.id === id);
		return found && { id: found.id, name: found.name, imageUrl: found.imageUrl, square: false };
	};
	const entry = (id: number | null | undefined): Shown | undefined => {
		const found = entries.find((e) => e.id === id);
		return found && { id: found.id, name: found.name, imageUrl: found.artworkUrl, square: true };
	};
	return { offers, card, entry, active, messages, visible, face: (id: number) => faceOf(players.find((p) => p.id === id)?.avatarUrl ?? ''), prestige, unanswered, player: (id: number) => players.find((p) => p.id === id)?.displayName, collection: (id: number) => collections.find((c) => c?.id === id) };
}
type Looked = Awaited<ReturnType<typeof look>>;

function describe({ id, notice, createdAt, readAt }: SavedNotice, locale: Locale, found: Looked): NoticeRow {
	const t = TEXTS[locale];
	const num = (n: number) => n.toLocaleString(HTML_LANG[locale]);
	const more = (first: string, left: number) => (left > 0 ? fill(t.andMore, { first, more: num(left) }) : first);
	// a name stays as it was written, and the words that stand for one don't
	const sentence = (text: string) => ([t.someone, t.someCard, t.someEntry].some((word) => text.startsWith(word)) ? text[0]!.toUpperCase() + text.slice(1) : text);
	const to = (path: string) => localized(path, locale);

	const n = notice as Notice & { cardId?: number; entryId?: number; by?: number; count?: number };
	let picture = n.cardId !== undefined ? found.card(n.cardId) : found.entry(n.entryId);
	const item = picture?.name ?? (n.entryId !== undefined ? t.someEntry : t.someCard);
	const values: Record<string, string> & Record<'card' | 'by' | 'id', string> = {
		card: item,
		items: more(item, (n.count ?? 1) - 1),
		count: num(n.count ?? 0),
		by: (n.by !== undefined && found.player(n.by)) || t.someone,
		id: String(n.by ?? ''),
	};
	let href = picture && to(`/beta/card/${keyOf(picture.square ? 'discoteca' : 'cards', picture.id)}`);
	let link: Link | undefined;
	let ask: NoticeRow['ask'];
	const extra: string[] = [];

	if ('auctionId' in notice) {
		const running = found.active.includes(notice.auctionId);
		if (running) link = { href: to(`/beta/mercado/leiloes?leilao=${notice.auctionId}`), text: notice.kind === 'outbid' ? t.actions.bidAgain : t.actions.auction, strong: notice.kind === 'outbid' };
	}
	if ('amount' in notice) values.amount = num(notice.amount);
	if ('coins' in notice) values.coins = num(notice.coins);
	if ('offerId' in notice) {
		const items = found.offers.filter((o) => o.offerId === notice.offerId);
		// an offer's `from` is who wrote it. they're the ones who read its answer
		const mine = notice.kind === 'accepted' || notice.kind === 'declined' ? 'from' : 'to';
		const side = (mineOnes: boolean) => items.filter((o) => (o.side === mine) === mineOnes);
		const shown = (o: (typeof items)[number]) => found.card(o.cardId) ?? found.entry(o.entryId);
		const list = (ones: typeof items) => (ones[0] ? more(shown(ones[0])?.name ?? t.someCard, ones.reduce((sum, o) => sum + o.count, 0) - 1) : t.someCard);
		values.give = list(side(true));
		values.receive = list(side(false));
		const first = side(false)[0];
		picture = first && shown(first);
		link = { href: to(`/beta/mercado/propostas?proposta=${notice.offerId}`), text: t.actions.trade, strong: false };
	}
	switch (notice.kind) {
		case 'outbid': values.current = num(notice.current); break;
		case 'sold': values.payout = num(notice.amount - notice.fee); break;
		case 'drawsFull': link = { href: to('/beta/girar'), text: t.actions.draw, strong: false }; break;
		case 'wishesOnSale': link = { href: to('/beta/loja'), text: t.actions.store, strong: false }; break;
		case 'collection': {
			const collection = found.collection(notice.subcategoryId);
			values.collection = collection?.name ?? t.someCollection;
			if (collection) href = to(`/beta/cards/${keyOf('cards', collection.id)}`);
			break;
		}
		case 'ascended':
		case 'ascendChanged':
			if (notice.kind === 'ascended') values.prestige = num(notice.prestige);
			if (found.prestige) link = { href: to('/beta/loja/prestigio'), text: t.actions.prestige, strong: false };
			break;
		case 'connectAsk':
			if (notice.closed || notice.until <= Date.now()) return { ...base(), title: sentence(fill(t.kinds.connectAsk.title, values)), body: [t.closed] };
			if (found.prestige) extra.push(t.kinds.connectAsk.prestige);
			ask = {};
			break;
		case 'ascendAsk':
			if (!found.prestige || !found.unanswered.includes(notice.ascensionId)) return { ...base(), title: sentence(fill(t.kinds.ascendAsk.title, values)), body: [t.closed] };
			ask = { confirm: t.kinds.ascendAsk.confirm };
			break;
	}
	const text = t.kinds[notice.kind] as unknown as { title: '{card}'; body?: '{card}' };
	// nothing left of what was traded
	const empty = 'offerId' in notice && !found.offers.some((o) => o.offerId === notice.offerId);
	const written = 'messageId' in notice ? found.messages.find((m) => m.id === notice.messageId) : undefined;
	const message = written && { ...written, by: values.by };
	const gift = notice.kind === 'pix' || notice.kind === 'donation' ? { thanked: !!notice.thanked } : undefined;
	const from = notice.kind === 'pix' || notice.kind === 'donation' || notice.kind === 'thanks' || notice.kind === 'reportUpheld' || notice.kind === 'reportDismissed'
		? { name: values.by, face: found.face(notice.by), href: found.visible.includes(notice.by) ? to(`/beta/jogador/${notice.by}`) : undefined } : undefined;
	const block = (notice.kind === 'reportUpheld' || notice.kind === 'reportDismissed') && found.visible.includes(notice.by) ? notice.by : undefined;
	return { ...base(), message, gift, from, block, title: sentence(fill(text.title, values)), body: [text.body && !empty && fill(text.body, values), ...extra].filter((line) => !!line) as string[], picture, href, link, ask };

	function base() {
		return { id, isNew: readAt === null, ago: agoOf(createdAt, locale), at: createdAt.toISOString() };
	}
}

export async function noticesPage({ id: userId, notifyDrawsFull, notifyWishInStore }: Player['user'], url: URL, locale: Locale) {
	const asked = Number(url.searchParams.get('antes'));
	const before = Number.isSafeInteger(asked) && asked > 0 && asked < 2 ** 31 ? asked : undefined;
	const saved = await NotificationsDB.list(userId, NOTICES_PER_PAGE + 1, before);
	const page = saved.slice(0, NOTICES_PER_PAGE);
	const found = await look(userId, page.map((s) => s.notice));
	return {
		rows: page.map((s) => describe(s, locale, found)),
		older: saved.length > NOTICES_PER_PAGE ? page.at(-1)!.id : undefined,
		isFirst: before === undefined,
		alerts: { drawsFull: notifyDrawsFull, wishInStore: notifyWishInStore },
	};
}
export type NoticesPage = Awaited<ReturnType<typeof noticesPage>>;
