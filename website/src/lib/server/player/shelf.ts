import { CardsDB } from '@girae/database/cards';
import { calculateCardDiscardReward } from '@girae/database/constants';
import { DiscotecaDB } from '@girae/database/discoteca';
import { EconomyDB } from '@girae/database/economy';
import { isUnrevealed } from '@girae/database/eventRules';
import { FoldersDB } from '@girae/database/folders';
import { SettingsDB } from '@girae/database/settings';
import { keyOf, type Kind } from '../../landing/play/keys';
import type { Player } from './resolve';

// what the pages of /beta/cards show. only reading: every change goes through the same routes as the app's

type User = Player['user'];

export const COLLECTIONS_PER_PAGE = 30;
export const CARDS_PER_PAGE = 48;
// one place is always for a missing card, if there is any
const PEEKS = 5;
const SIBLINGS = 7;
const MAX_PAGE = 1000;
const MAX_QUERY = 100;

export type Item = { key: string; id: number; name: string; imageUrl: string | null; square: boolean; rarity: string; count: number; below?: string | null };
export type Collection = { key: string; name: string; hue: number; owned: number; total: number; isGoal: boolean; square: boolean; cards: { id: number; name: string; imageUrl: string | null; owned: boolean }[] };
export type Paged<T> = { rows: T[]; total: number; page: number; pages: number };

export const VIEWS = ['repetidos', 'desejos', 'pastas'] as const;
export type View = (typeof VIEWS)[number];

// what each list can be ordered by, in the address as ?ordem=. the first is how it comes, and isn't in the address
const SORTS = {
	collections: { perto: 'closest', falta: 'missing', nome: 'name', novas: 'newest' },
	completas: { novas: 'newest', nome: 'name' },
	repetidos: { copias: undefined, raridade: 'rarity', nome: 'name', novas: 'newest' },
	desejos: { sua: undefined, raridade: 'rarity', nome: 'name', novas: 'newest' },
} as const;
type SortKey = { [K in keyof typeof SORTS]: keyof (typeof SORTS)[K] }[keyof typeof SORTS];
type SortBy = 'closest' | 'missing' | 'rarity' | 'name' | 'newest';
function sortIn(list: keyof typeof SORTS, url: URL) {
	const from: Partial<Record<SortKey, SortBy>> = SORTS[list];
	const sorts = Object.keys(from) as SortKey[];
	const sort = sorts.find((s) => s === url.searchParams.get('ordem')) ?? sorts[0]!;
	return { sorts, sort, sortBy: from[sort] };
}

const paged = <T>(rows: T[], total: number, page: number, size: number): Paged<T> => ({ rows, total, page, pages: Math.max(1, Math.ceil(total / size)) });

// which color each category has. the same places as in /beta/girar: events are black and don't count
async function shelves() {
	const [all, discoteca] = await Promise.all([CardsDB.getCategories(), SettingsDB.isDiscotecaEnabled()]);
	const normal = all.filter((c) => !c.isHidden && !c.eventStartsAt);
	const place = (id: number) => normal.findIndex((c) => c.id === id);
	return {
		discoteca, place, discotecaPlace: normal.length,
		categories: all.filter((c) => !c.isHidden && !isUnrevealed(c)).map(({ id, name }) => ({ key: String(id), name })),
	};
}
type Shelves = Awaited<ReturnType<typeof shelves>>;

type Peek = { groupId: number; id: number; name: string; imageUrl: string | null; owned: boolean };
// a missing card is only its name, on the wall and inside a collection
const hidden = <T extends { imageUrl: string | null }>(item: T, owned: boolean): T => (owned ? item : { ...item, imageUrl: null });
const peeksOf = (peeks: Peek[], groupId: number) => peeks.filter((p) => p.groupId === groupId).slice(0, PEEKS).map(({ id, name, imageUrl, owned }) => hidden({ id, name, imageUrl, owned }, owned));

async function cardCollections(userId: number, place: Shelves['place'], opts: { query?: string; categoryId?: number; page: number; done: boolean | undefined; limit?: number; sortBy?: 'closest' | 'missing' | 'name' | 'newest' }) {
	const { page, done, limit = COLLECTIONS_PER_PAGE, sortBy = 'closest', ...rest } = opts;
	const { rows, total } = await CardsDB.getUserCollectionProgress(userId, {
		...rest, limit, offset: (page - 1) * limit, sortBy, completionFilter: done === undefined ? 'all' : done ? 'completed' : 'incomplete',
	});
	const peeks = await CardsDB.getCollectionPeeks(userId, rows.map((r) => r.subcategoryId), PEEKS - 1, PEEKS);
	return paged(rows.map((r): Collection => ({
		key: keyOf('cards', r.subcategoryId), name: r.subcategoryName, hue: place(r.categoryId), owned: r.owned, total: r.total, isGoal: r.isGoal, square: false, cards: peeksOf(peeks, r.subcategoryId),
	})), total, page, limit);
}

// 40 genres, so all of them at once
async function genreCollections(userId: number, hue: number, opts: { query?: string; done?: boolean; sortBy?: 'closest' | 'missing' | 'name' | 'newest' }) {
	const { rows } = await DiscotecaDB.getGenreProgress(userId, { query: opts.query, limit: 200 });
	const orders: Record<NonNullable<typeof opts.sortBy>, (a: (typeof rows)[number], b: (typeof rows)[number]) => number> = {
		closest: (a, b) => b.owned / b.total - a.owned / a.total,
		missing: (a, b) => a.total - a.owned - (b.total - b.owned) || b.total - a.total,
		name: (a, b) => plainName(a.name).localeCompare(plainName(b.name), 'pt'),
		newest: (a, b) => b.id - a.id,
	};
	const kept = rows.filter((g) => opts.done === undefined || (g.owned === g.total) === opts.done).sort(orders[opts.sortBy ?? 'closest']);
	const peeks = await DiscotecaDB.getGenrePeeks(userId, kept.map((g) => g.id), PEEKS - 1, PEEKS);
	return kept.map((g): Collection => ({
		key: keyOf('discoteca', g.id), name: plainName(g.name), hue, owned: g.owned, total: g.total, isGoal: g.isGoal, square: true, cards: peeksOf(peeks, g.id),
	}));
}
// the query puts the genre's emoji first, for the chats
const plainName = (name: string) => name.replace(/^\P{L}+/u, '') || name;

type CardRow = { id: number; name: string; imageUrl: string | null; rarityName: string; subcategoryName?: string | null };
type EntryRow = { id: number; name: string; imageUrl: string | null; rarityName: string; artistName: string; ownedCount: number };
const cardItem = (c: CardRow, count: number): Item => ({ key: keyOf('cards', c.id), id: c.id, name: c.name, imageUrl: c.imageUrl, square: false, rarity: c.rarityName, count, below: c.subcategoryName });
const entryItem = (e: EntryRow): Item => ({ key: keyOf('discoteca', e.id), id: e.id, name: e.name, imageUrl: e.imageUrl, square: true, rarity: e.rarityName, count: e.ownedCount, below: e.artistName });

async function withCounts(userId: number, rows: CardRow[]) {
	const counts = new Map((await CardsDB.getOwnedCardQuantities(userId, rows.map((r) => r.id))).map((c) => [c.cardId, c.count]));
	return rows.map((r) => cardItem(r, counts.get(r.id) ?? 0));
}

const pageIn = (url: URL) => Math.min(MAX_PAGE, Math.max(1, Math.trunc(Number(url.searchParams.get('pagina'))) || 1));

// everything about what to show is in the address, so going back or sharing it works
export async function cardsPage(user: User, url: URL) {
	const shelf = await shelves();
	const asked = url.searchParams;
	const page = pageIn(url);
	const query = asked.get('q')?.trim().slice(0, MAX_QUERY) || undefined;
	const view = VIEWS.find((v) => v === asked.get('ver'));
	const inDiscoteca = asked.get('categoria') === 'discoteca' && shelf.discoteca && view !== 'repetidos';
	const category = shelf.categories.find((c) => c.key === asked.get('categoria'));
	const categoryId = category && Number(category.key);
	const done = asked.get('completas') === '1';
	const count = await CardsDB.getUserCardsCount(user.id);
	// a search and the folders have an order of their own
	const { sortBy, ...order } = view === 'pastas' || (query && !view) ? { sorts: [], sort: undefined, sortBy: undefined } : sortIn(view ?? (done ? 'completas' : 'collections'), url);
	const wallSort = sortBy === 'rarity' ? undefined : sortBy;
	const cardSort = sortBy === 'closest' || sortBy === 'missing' ? undefined : sortBy;
	const about = {
		...order, count, view, query, done, category: inDiscoteca ? 'discoteca' : category?.key,
		categories: [...shelf.categories, ...(shelf.discoteca && view !== 'repetidos' ? [{ key: 'discoteca', name: 'Discoteca' }] : [])],
	};
	const offset = (page - 1) * CARDS_PER_PAGE;
	const items = { limit: CARDS_PER_PAGE, offset };

	if (view === 'pastas') return { ...about, show: 'folders' as const, folders: (await FoldersDB.list(user.id)).filter((f) => f.kind === 'cards' || shelf.discoteca) };
	if (view === 'repetidos') {
		const { rows, total } = await CardsDB.getDuplicateCards(user.id, { categoryId, query, sortBy: cardSort, ...items });
		return { ...about, show: 'items' as const, items: paged(rows.map((r) => cardItem(r, r.ownedCount)), total, page, CARDS_PER_PAGE), collections: [], albums: [] };
	}
	if (view === 'desejos') {
		const { rows, total } = inDiscoteca
			? await DiscotecaDB.getWishlist(user.id, { sortBy: cardSort, ...items }).then((w) => ({ rows: w.rows.map(entryItem), total: w.total }))
			: await CardsDB.getWishlist(user.id, { categoryId, query, viewerId: user.id, sortBy: cardSort, ...items }).then((w) => ({ rows: w.rows.map((r) => cardItem(r, Number(r.viewerOwnedCount))), total: w.total }));
		return { ...about, show: 'items' as const, items: paged(rows, total, page, CARDS_PER_PAGE), collections: [], albums: [] };
	}
	if (query && inDiscoteca) {
		const [found, collections] = await Promise.all([
			DiscotecaDB.searchEntriesPage(user.id, query, CARDS_PER_PAGE, offset),
			page === 1 ? genreCollections(user.id, shelf.discotecaPlace, { query }) : [],
		]);
		return { ...about, show: 'items' as const, items: paged(found.rows.map(entryItem), found.filteredTotal, page, CARDS_PER_PAGE), collections, albums: [] };
	}
	if (query) {
		const [found, collections, albums] = await Promise.all([
			CardsDB.searchAllCardsPaginated({ query, categoryId, ...items }),
			page === 1 ? cardCollections(user.id, shelf.place, { query, categoryId, page: 1, done: undefined, limit: 6 }) : undefined,
			page === 1 && !category && shelf.discoteca ? DiscotecaDB.searchEntriesPage(user.id, query, 8, 0) : undefined,
		]);
		return {
			...about, show: 'items' as const, items: paged(await withCounts(user.id, found.rows), found.total, page, CARDS_PER_PAGE),
			collections: collections?.rows ?? [], albums: albums?.rows.map(entryItem) ?? [],
		};
	}
	if (inDiscoteca) {
		const rows = await genreCollections(user.id, shelf.discotecaPlace, { done, sortBy: wallSort });
		return { ...about, show: 'collections' as const, collections: { rows, total: rows.length, page: 1, pages: 1 } };
	}
	return { ...about, show: 'collections' as const, collections: await cardCollections(user.id, shelf.place, { categoryId, page, done, sortBy: wallSort }) };
}

export async function collectionPage(user: User, { kind, id }: { kind: Kind; id: number }, url: URL) {
	const shelf = await shelves();
	const page = pageIn(url);
	const missing = url.searchParams.get('faltam') === '1';
	const filter = missing ? { ownedFilter: 'missing' as const } : {};
	const listed = { ...filter, ownedFirst: true };
	const offset = (page - 1) * CARDS_PER_PAGE;

	if (kind === 'discoteca') {
		const genre = shelf.discoteca && (await DiscotecaDB.getSubcategory(id));
		if (!genre) return undefined;
		const [found, goals] = await Promise.all([DiscotecaDB.getEntriesForGenre(id, user.id, CARDS_PER_PAGE, offset, listed), DiscotecaDB.getGoalIds(user.id)]);
		return {
			kind, id, name: genre.name, category: { key: 'discoteca', name: 'Discoteca' }, hue: shelf.discotecaPlace, missing, isGoal: goals.includes(id), owned: found.owned, total: found.total,
			items: paged(found.rows.map((e) => hidden(entryItem(e), e.ownedCount > 0)), found.filteredTotal, page, CARDS_PER_PAGE),
		};
	}
	const collection = await CardsDB.getSubcategory(id);
	const category = collection && (await CardsDB.getCategory(collection.categoryId));
	if (!category || isUnrevealed(category)) return undefined;
	const [stats, rows, isGoal] = await Promise.all([
		CardsDB.getSubcategoryStats(id, user.id, filter),
		CardsDB.getCardsInSubcategoryForUserFiltered(id, user.id, { ...listed, limit: CARDS_PER_PAGE, offset }),
		CardsDB.isOnGoals(user.id, id),
	]);
	return {
		kind, id, name: collection.name, category: { key: String(category.id), name: category.name }, hue: shelf.place(category.id), missing, isGoal, owned: stats.owned, total: stats.total,
		// one in an auction left the player's cards, but is still theirs
		items: paged(rows.map((r) => hidden(cardItem(r, r.inAuction ? Math.max(1, r.ownedCount) : r.ownedCount), r.ownedCount > 0 || r.inAuction)), stats.filteredTotal, page, CARDS_PER_PAGE),
	};
}

export async function itemPage(user: User, { kind, id }: { kind: Kind; id: number }) {
	const shelf = await shelves();
	const [folders, inside, rate, market] = await Promise.all([FoldersDB.list(user.id), FoldersDB.idsWith(user.id, kind, id), EconomyDB.getIncomeInflationRate(), SettingsDB.isTradeMarketEnabled()]);
	const shared = (rarity: string) => ({
		kind, id, rarity, market, worth: calculateCardDiscardReward(rarity, 1, rate),
		folders: folders.filter((f) => f.kind === kind).map((f) => ({ id: f.id, name: f.name, has: inside.includes(f.id) })),
	});

	if (kind === 'discoteca') {
		const entry = shelf.discoteca && (await DiscotecaDB.getEntryWithDetails(id));
		if (!entry) return undefined;
		const [mine, onWishlist, isFavorite, [genre]] = await Promise.all([
			DiscotecaDB.getUserDiscoteca(user.id, id), DiscotecaDB.isOnWishlist(user.id, id), DiscotecaDB.isFavorite(user.id, id), DiscotecaDB.getSubcategoriesForEntry(id),
		]);
		const [found, peeks] = genre ? await Promise.all([DiscotecaDB.getGenreProgress(user.id, { ids: [genre.id] }), DiscotecaDB.getGenrePeeks(user.id, [genre.id], SIBLINGS, 0)]) : [];
		const progress = found?.rows[0];
		return {
			...shared(entry.rarityName), name: entry.name, artist: entry.artistName as string | undefined, type: entry.type as 'album' | 'single' | undefined, imageUrl: entry.artworkUrl,
			hue: shelf.discotecaPlace, count: mine?.count ?? 0, tradable: mine?.tradable ?? false, inAuction: false, onWishlist, isFavorite,
			from: progress && genre && { key: keyOf(kind, genre.id), name: genre.name, owned: progress.owned, total: progress.total, cards: siblings(peeks, id) },
		};
	}
	const card = await CardsDB.getCardWithDetails(id);
	if (!card || isUnrevealed(card)) return undefined;
	const from = card.subcategoryId;
	const [mine, onWishlist, inAuction, [progress], peeks, collection] = await Promise.all([
		CardsDB.getUserCard(user.id, id), CardsDB.isOnWishlist(user.id, id), CardsDB.isInAuctionBy(user.id, id),
		CardsDB.getCollectionProgress(user.id, from ? [from] : []), CardsDB.getCollectionPeeks(user.id, from ? [from] : [], SIBLINGS, 0), from ? CardsDB.getSubcategory(from) : undefined,
	]);
	return {
		...shared(card.rarityName), name: card.name, artist: undefined, type: undefined, imageUrl: card.imageUrl, hue: collection ? shelf.place(collection.categoryId) : 0,
		count: mine?.count ?? 0, tradable: mine?.tradable ?? false, inAuction, onWishlist, isFavorite: user.favoriteCardId === id,
		from: progress && collection && { key: keyOf(kind, collection.id), name: collection.name, owned: progress.owned, total: progress.total, cards: siblings(peeks, id) },
	};
}
const siblings = (peeks: Peek[] | undefined, id: number) => (peeks ?? []).filter((p) => p.id !== id).slice(0, SIBLINGS - 1).map(({ id, name, imageUrl }) => ({ id, name, imageUrl }));

export async function folderPage(user: User, id: number) {
	const folder = await FoldersDB.get(id);
	if (!folder || folder.userId !== user.id) return undefined;
	const ids = await FoldersDB.getItemIds(id);
	const items = folder.kind === 'cards'
		? await withCounts(user.id, await CardsDB.getCardsByIds(ids))
		: await Promise.all([DiscotecaDB.getEntriesByIds(ids), DiscotecaDB.getOwnedEntryQuantities(user.id, ids)]).then(([rows, counts]) =>
			rows.map((e) => entryItem({ ...e, imageUrl: e.artworkUrl, ownedCount: counts.find((c) => c.entryId === e.id)?.count ?? 0 })));
	const byId = new Map(items.map((i) => [i.id, i]));
	return { id, name: folder.name, kind: folder.kind, items: ids.flatMap((i) => byId.get(i) ?? []) };
}

export type CardsPage = Awaited<ReturnType<typeof cardsPage>>;
export type CollectionPage = NonNullable<Awaited<ReturnType<typeof collectionPage>>>;
export type ItemPage = NonNullable<Awaited<ReturnType<typeof itemPage>>>;
export type FolderPage = NonNullable<Awaited<ReturnType<typeof folderPage>>>;
