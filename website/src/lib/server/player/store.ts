import { CardsDB } from '@girae/database/cards';
import { GIRO_PACKAGE_TIERS } from '@girae/database/constants';
import { DiscotecaDB } from '@girae/database/discoteca';
import { EconomyDB } from '@girae/database/economy';
import { SettingsDB } from '@girae/database/settings';
import { StorefrontDB } from '@girae/database/storefront';
import { UsersDB } from '@girae/database/users';
import { VanitiesDB } from '@girae/database/vanities';
import { STORE, type StoreSection } from '../../landing/play/keys';
import { nextRefreshUTC } from '../../trpc/routes/telegram/storefrontReset';
import type { Player } from './resolve';

// what the store shows, in /app and in /beta/loja. only reading: buying is in the telegram.* routes

type User = Player['user'];

export const ITEMS_PER_PAGE = 24;
const PEEKS = 5;
const STOREFRONT_BASE_PRICE = 30000;

export const storefrontPrice = async () => Math.round(STOREFRONT_BASE_PRICE * (await EconomyDB.getInflationRate()));

export async function withInflatedPrices<T extends { price: number }>(result: { rows: T[]; total: number }) {
	const rate = await EconomyDB.getInflationRate();
	return { ...result, rows: result.rows.map((row) => ({ ...row, price: Math.round(row.price * rate) })) };
}

// same 03:00 UTC boundary CronJobs.runMidnightReset runs on (packages/commandeer/index.ts)
export function nextMidnightUTC(): Date {
	const now = new Date();
	const next = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 3, 0, 0, 0));
	if (now.getUTCHours() >= 3) next.setUTCDate(next.getUTCDate() + 1);
	return next;
}

export async function storefrontFor(userId: number) {
	const [state, price, hasDiscoteca] = await Promise.all([StorefrontDB.getState(), storefrontPrice(), SettingsDB.isDiscotecaEnabled()]);
	const [cards, entries, bought] = await Promise.all([
		CardsDB.getCardsWithDetailsByIds(state.cardIds),
		hasDiscoteca ? DiscotecaDB.getEntriesByIds(state.entryIds) : [],
		StorefrontDB.listBought(userId, state.id),
	]);
	return {
		cards: cards.map((card) => ({ ...card, price, alreadyBought: bought.some((b) => b.cardId === card.id) })),
		entries: entries.map(({ artworkUrl, ...entry }) => ({ ...entry, imageUrl: artworkUrl, price, alreadyBought: bought.some((b) => b.entryId === entry.id) })),
		resetsAt: nextRefreshUTC().toISOString(),
	};
}

export async function storePage(user: User) {
	const [front, hand, rate, prestige, sections] = await Promise.all([
		storefrontFor(user.id),
		StorefrontDB.randomPictures(4),
		EconomyDB.getInflationRate(),
		SettingsDB.isPrestigeEnabled(),
		Promise.all((Object.keys(STORE) as StoreSection[]).map(async (section) => {
			const { rows, total } = await VanitiesDB.listStoreItemsByPopularity(STORE[section], { limit: PEEKS });
			return { section, total, pictures: rows.map((r) => r.itemURL) };
		})),
	]);
	return {
		packs: GIRO_PACKAGE_TIERS.map(({ giros, price }) => ({ giros, price: Math.round(price * rate) })),
		// beside the pack, only to look at
		hand,
		// the place in `packs` of the one on sale. past the end when all were bought
		next: user.giroPackagesBoughtToday,
		packsResetAt: nextMidnightUTC().getTime(),
		legendaries: [
			...front.cards.map((c) => ({ id: c.id, name: c.name, imageUrl: c.imageUrl, rarity: c.rarityName, from: c.subcategoryName, price: c.price, bought: c.alreadyBought, square: false })),
			...front.entries.map((e) => ({ id: e.id, name: e.name, imageUrl: e.imageUrl, rarity: e.rarityName, from: e.artistName, price: e.price, bought: e.alreadyBought, square: true })),
		],
		legendariesResetAt: Date.parse(front.resetsAt),
		sections,
		prestige: prestige ? user.prestige : null,
	};
}
export type StorePage = Awaited<ReturnType<typeof storePage>>;

export const SORTS = ['novos', 'baratos', 'seus'] as const;
type Sort = (typeof SORTS)[number];

export async function sectionPage({ user, platform, platformId }: Player, section: StoreSection, url: URL) {
	const type = STORE[section];
	const query = url.searchParams.get('q')?.trim().slice(0, 100) || undefined;
	const sort = SORTS.find((s) => s === url.searchParams.get('ver') && !(s === 'seus' && query)) as Sort | undefined;
	const asked = Number(url.searchParams.get('pagina'));
	const page = Number.isInteger(asked) && asked > 0 ? Math.min(asked, 1000) : 1;
	const opts = { query, limit: ITEMS_PER_PAGE, offset: (page - 1) * ITEMS_PER_PAGE };

	const [profile, owned] = await Promise.all([UsersDB.getUserProfileByPlatformAccount(platform, platformId), VanitiesDB.getBoughtItemIds(user.id)]);
	const equipped = UsersDB.getEquippedItemIds(profile?.user_profiles)[type];
	const found = sort === 'seus' ? await VanitiesDB.listOwnedStoreItems(user.id, type, { ...opts, equippedId: equipped })
		: sort === 'novos' ? await VanitiesDB.listStoreItemsByRecency(type, opts)
		: sort === 'baratos' ? await VanitiesDB.listStoreItemsByPrice(type, opts)
		: await VanitiesDB.listStoreItemsByPopularity(type, opts);
	const { rows, total } = await withInflatedPrices<{ id: number; title: string; description: string; price: number; itemURL: string }>(found);
	return {
		section, type, sort, query, owned, equipped,
		items: { rows: rows.map(({ id, title, description, price, itemURL }) => ({ id, title, description, price, itemURL })), total, page, pages: Math.max(1, Math.ceil(total / ITEMS_PER_PAGE)) },
	};
}
export type SectionPage = Awaited<ReturnType<typeof sectionPage>>;
