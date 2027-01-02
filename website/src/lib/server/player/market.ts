import { AuctionsDB } from '@girae/database/auctions';
import { MAX_ITEMS_PER_TRADE_SIDE } from '@girae/database/constants';
import { SettingsDB } from '@girae/database/settings';
import { TradeBrowseDB } from '@girae/database/tradeBrowse';
import { TradeMarketDB } from '@girae/database/tradeMarket';
import { parseKey, type MarketTab } from '../../landing/play/keys';
import type { Player } from './resolve';
import { itemPage } from './shelf';

// what /beta/mercado shows. only reading: changes go through telegram.trades and telegram.auctions

type User = Player['user'];
export const MARKET_PER_PAGE = 20;
const BIDS_SHOWN = 5;

const numberIn = (url: URL, name: string) => {
	const n = Number(url.searchParams.get(name));
	return Number.isInteger(n) && n > 0 && n < 2 ** 31 ? n : undefined;
};
const queryIn = (url: URL) => url.searchParams.get('q')?.trim().slice(0, 100) || undefined;
function paging(url: URL) {
	const page = Math.min(numberIn(url, 'pagina') ?? 1, 1000);
	return { limit: MARKET_PER_PAGE, offset: (page - 1) * MARKET_PER_PAGE, of: (total: number) => ({ page, pages: Math.max(1, Math.ceil(total / MARKET_PER_PAGE)) }) };
}

// the item an address asks for. a card of an event that hasn't started isn't there
async function wantedIn(user: User, url: URL) {
	const key = parseKey(url.searchParams.get('quer') ?? '');
	const item = key && (await itemPage(user, key));
	if (!key || !item) return undefined;
	return { cardId: key.kind === 'cards' ? key.id : null, entryId: key.kind === 'cards' ? null : key.id, name: item.name, imageUrl: item.imageUrl, rarityName: item.rarity };
}

async function homePage(user: User, url: URL) {
	const { of, ...page } = paging(url);
	const before = numberIn(url, 'antes');
	const [waiting, wished, others] = await Promise.all([
		TradeBrowseDB.getOffers(user.id, 'received', { limit: 2, offset: 0 }),
		TradeBrowseDB.getWished(user.id, page),
		TradeBrowseDB.getOthers(user.id, { before, limit: 60 }),
	]);
	return { view: 'home' as const, waiting: waiting.rows.map(outdated).filter((o) => o.status === 'waiting'), wished: { rows: wished.rows, ...of(wished.total) }, others };
}

async function searchPage(url: URL, query: string) {
	const { of, ...page } = paging(url);
	const { rows, total } = await TradeBrowseDB.getItems('everything', { query, ...page });
	return { view: 'search' as const, query, rows, ...of(total) };
}

async function holdersPage(user: User, url: URL, item: NonNullable<Awaited<ReturnType<typeof wantedIn>>>) {
	const { of, ...page } = paging(url);
	const { rows, total } = await TradeBrowseDB.whoHas(user.id, item, page);
	return { view: 'holders' as const, item, rows, ...of(total) };
}

// what each of the two has up for trade that the other wants
export async function pairOf(userId: number, partnerId: number) {
	const wantedBy = (who: number, from: number) => TradeBrowseDB.getItems({ troco: from }, { wishedBy: who, onlyWished: true, limit: 2, offset: 0 });
	const [give, get] = await Promise.all([wantedBy(partnerId, userId), wantedBy(userId, partnerId)]);
	const one = (rows: typeof give.rows) => rows.map((i) => ({ ...i, count: 1 }));
	return { give: one(give.rows), get: one(get.rows), wanted: { mine: give.total, theirs: get.total } };
}

// a trade being put together: from a listing, with a player, or as an answer to an offer
async function composePage(user: User, url: URL) {
	// one or more, as in 344,d12. `dou` is what this player gives, when it comes from a message in the chat
	const itemsIn = (name: string) => (url.searchParams.get(name) ?? '').split(',').slice(0, MAX_ITEMS_PER_TRADE_SIDE).flatMap((text) => {
		const key = parseKey(text);
		return key ? [{ cardId: key.kind === 'cards' ? key.id : null, entryId: key.kind === 'cards' ? null : key.id }] : [];
	});
	const trade = await TradeBrowseDB.getTrade(user.id, { listingId: numberIn(url, 'anuncio'), partnerId: numberIn(url, 'jogador'), offerId: numberIn(url, 'proposta'), want: itemsIn('quer'), give: itemsIn('dou') });
	if (!trade) return { view: 'compose' as const, trade: null, given: [], picked: [] };
	const { offer, listing, partner } = trade;
	if (offer) return { view: 'compose' as const, trade, given: offer.mine, picked: offer.theirs };
	if (url.searchParams.has('par')) {
		const { give, get } = await pairOf(user.id, partner.id);
		return { view: 'compose' as const, trade, given: give, picked: get };
	}
	if (trade.give.length) return { view: 'compose' as const, trade, given: trade.give, picked: trade.want };
	// what they'd take from me, when there is only one thing
	const sets = listing?.options.filter((option) => option.every((i) => i.owned >= i.count)) ?? [];
	const wished = !listing || listing.wantsWishlist ? await TradeBrowseDB.getItems({ troco: user.id }, { wishedBy: partner.id, onlyWished: true, limit: 1, offset: 0 }) : { rows: [], total: 0 };
	const fits = [...sets, ...wished.rows.map((i) => [{ ...i, count: 1 }])];
	return { view: 'compose' as const, trade, given: sets.length + wished.total === 1 ? fits[0]! : [], picked: listing?.give ?? trade.want };
}

async function offersPage(user: User, url: URL) {
	const box = url.searchParams.get('caixa') === 'enviadas' ? ('sent' as const) : ('received' as const);
	const { of, ...page } = paging(url);
	const { rows, total } = await TradeBrowseDB.getOffers(user.id, box, page);
	const asked = numberIn(url, 'proposta');
	const id = asked ?? rows[0]?.id;
	const open = id === undefined ? null : await TradeBrowseDB.getOffer(user.id, id);
	return { view: 'offers' as const, box, rows: rows.map(outdated), ...of(total), asked: asked !== undefined, open: open && outdated(open) };
}
// one that ran out stays as waiting until the next sweep
const outdated = <T extends { status: string; expiresAt: Date }>(offer: T): T => (offer.status === 'waiting' && offer.expiresAt <= new Date() ? { ...offer, status: 'expired' } : offer);

type AuctionRow = Awaited<ReturnType<typeof AuctionsDB.listActiveAuctions>>['rows'][number];
const lotOf = (user: User, { auction, cardName, cardImageUrl, rarityName, sellerName }: AuctionRow, bidOn: number[]) => ({
	id: auction.id, cardId: auction.cardId, name: cardName, imageUrl: cardImageUrl, rarityName, seller: sellerName,
	price: auction.currentBid ?? auction.startingBid, expiresAt: auction.expiresAt, status: auction.status, mine: auction.sellerId === user.id,
	standing: auction.currentBidderId === user.id ? (auction.status === 'active' ? 'leading' as const : 'won' as const) : auction.status === 'active' && bidOn.includes(auction.id) ? ('outbid' as const) : null,
});

async function auctionsPage(user: User, url: URL) {
	const show = (['lances', 'meus'] as const).find((s) => s === url.searchParams.get('ver'));
	const query = show ? undefined : queryIn(url);
	const { of, ...page } = paging(url);
	const asked = numberIn(url, 'leilao');
	const [{ rows, total }, details] = await Promise.all([
		AuctionsDB.listActiveAuctions(show === 'meus' ? { ...page, status: null, sellerId: user.id } : show ? { ...page, status: null, biddingUserId: user.id } : { ...page, query, sortBy: 'ending' }),
		asked === undefined ? undefined : AuctionsDB.getAuction(asked),
	]);
	const [bidOn, bids] = await Promise.all([
		AuctionsDB.getBidAmong(user.id, [...rows.map((r) => r.auction.id), ...(details ? [details.auction.id] : [])]),
		details ? AuctionsDB.getRecentBids(details.auction.id, BIDS_SHOWN) : [],
	]);
	const open = details && {
		...lotOf(user, details, bidOn),
		// what computeMinimumBid asks for
		rules: { currentBid: details.auction.currentBid, startingBid: details.auction.startingBid, bidIncrement: details.auction.bidIncrement, overtimeIncrement: details.auction.overtimeIncrement, capPrice: details.auction.capPrice, expiresAt: details.auction.expiresAt },
		bids: bids.map(({ id, bidderName, amount }) => ({ id, name: bidderName, amount })),
	};
	return { view: 'auctions' as const, show, query, rows: rows.map((r) => lotOf(user, r, bidOn)), ...of(total), asked: asked !== undefined, open: open ?? null };
}

async function announcePage(user: User, url: URL, trades: boolean) {
	if (!trades || url.searchParams.get('tipo') === 'leilao') return { view: 'announce' as const, kind: 'auction' as const, left: await AuctionsDB.leftToday(user.id) };
	const [shelf, want] = await Promise.all([TradeBrowseDB.getShelf(user.id), wantedIn(user, url)]);
	return { view: 'announce' as const, kind: 'trade' as const, isPrivate: user.privacyMode, shelf, want: want ? { ...want, count: 1, owned: 0 } : null };
}

// null: trades are turned off, and there's only the auctions
export async function marketPage(user: User, tab: MarketTab | undefined, url: URL) {
	const trades = await SettingsDB.isTradeMarketEnabled();
	const page = async () => {
		if (tab === 'leiloes') return auctionsPage(user, url);
		if (tab === 'anunciar') return announcePage(user, url, trades);
		if (!trades) return null;
		if (tab === 'anuncios') return { view: 'listings' as const, rows: await TradeBrowseDB.getListings(user.id) };
		if (tab === 'propostas') return url.searchParams.has('mudar') ? composePage(user, url) : offersPage(user, url);
		if (url.searchParams.has('anuncio') || url.searchParams.has('jogador')) return composePage(user, url);
		const wanted = await wantedIn(user, url);
		if (wanted) return holdersPage(user, url, wanted);
		const query = queryIn(url);
		return query ? searchPage(url, query) : homePage(user, url);
	};
	const [shown, waiting] = await Promise.all([page(), trades ? TradeMarketDB.countWaiting(user.id) : 0]);
	return shown && { trades, waiting, tab, shown };
}
export type MarketPage = NonNullable<Awaited<ReturnType<typeof marketPage>>>;
type Shown = MarketPage['shown'];
export type View<V extends Shown['view']> = Extract<Shown, { view: V }>;
