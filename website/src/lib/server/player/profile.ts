import { CardsDB } from '@girae/database/cards';
import { DEFAULT_BIO } from '@girae/database/constants';
import { DiscotecaDB } from '@girae/database/discoteca';
import { cleanHandle } from '@girae/database/handleRules';
import { SettingsDB } from '@girae/database/settings';
import { BlocksDB } from '@girae/database/blocks';
import { UsersDB } from '@girae/database/users';
import { VanitiesDB } from '@girae/database/vanities';
import type { PageStyle, PlacedSticker } from '@girae/database/pageStyle';
import { EDITOR, type EditorTab, type Favorite } from '../../landing/play/keys';
import { faceOf } from './draws';
import type { Player } from './resolve';
import { ITEMS_PER_PAGE } from './store';

// what /beta/perfil, its editor and the settings show. only reading: every change goes through the telegram.* routes

const COMPLETED = 6;

async function favorite(id: number | null): Promise<Favorite | null> {
	const entry = id ? await DiscotecaDB.getEntryWithDetails(id) : undefined;
	return entry ? { id: entry.id, name: entry.name, by: entry.artistName, imageUrl: entry.artworkUrl } : null;
}

export type PageSticker = PlacedSticker & { url: string | null };

// what they no longer own is left out. the favorite card has no address here, because it can change apart from the page
async function pageOf(userId: number, { pageStyle, favoriteColor }: { pageStyle: PageStyle | null; favoriteColor: string }) {
	const { color = favoriteColor, font = 'girae', backgroundId, stickers = [] } = pageStyle ?? {};
	const owned = await VanitiesDB.getOwnedItemsByIds(userId, [backgroundId, ...stickers.map((s) => s.id)].filter((id) => typeof id === 'number'));
	const urlOf = (id: PlacedSticker['id'] | null | undefined, type: 'background' | 'sticker') => owned.find((i) => i.id === id && i.type === type)?.itemURL ?? null;
	const url = urlOf(backgroundId, 'background');
	return {
		color, font, background: backgroundId && url ? { id: backgroundId, url } : null,
		stickers: stickers.map((s): PageSticker => ({ ...s, url: urlOf(s.id, 'sticker') })).filter((s) => s.id === 'card' || s.url),
	};
}
export type PageLook = Awaited<ReturnType<typeof pageOf>>;

type User = Player['user'];

async function mine({ user, platform, platformId }: Player) {
	const row = await UsersDB.getUserProfileByPlatformAccount(platform, platformId);
	if (!row) throw new Error(`player ${user.id} has no profile`);
	return shownOf(user, row.user_profiles);
}

export async function shownOf(user: User, profile: NonNullable<Awaited<ReturnType<typeof UsersDB.getByHandle>>>['profile']) {
	const discoteca = await SettingsDB.isDiscotecaEnabled();
	const [look, card, album, song] = await Promise.all([
		pageOf(user.id, profile),
		user.favoriteCardId ? CardsDB.getCardWithDetails(user.favoriteCardId) : undefined,
		favorite(discoteca ? profile.favoriteDiscotecaAlbumId : null),
		favorite(discoteca ? profile.favoriteDiscotecaSingleId : null),
	]);
	const favorites = { card: card ? ({ id: card.id, name: card.name, by: card.subcategoryName, imageUrl: card.imageUrl } satisfies Favorite) : null, album, song };
	return { profile, discoteca, favorites, look, bio: profile.bio === DEFAULT_BIO ? '' : profile.bio };
}

export async function numbersOf(user: User) {
	const [count, completed, prestige] = await Promise.all([CardsDB.getUserCardsCount(user.id), completedOf(user.id), SettingsDB.isPrestigeEnabled()]);
	return { count, completed, prestige: prestige ? user.prestige : null };
}

async function completedOf(userId: number) {
	const { rows, total } = await CardsDB.getUserCollectionProgress(userId, { completionFilter: 'completed', limit: COMPLETED });
	const samples = await CardsDB.getSampleCards('collection', rows.filter((r) => !r.imageUrl).map((r) => r.subcategoryId), 1);
	return { total, rows: rows.map((r) => ({ id: r.subcategoryId, name: r.subcategoryName, imageUrl: r.imageUrl ?? samples.find((s) => s.groupId === r.subcategoryId)?.imageUrl ?? null })) };
}

export async function profilePage(player: Player) {
	const [{ profile, discoteca, favorites, look, bio }, numbers] = await Promise.all([mine(player), numbersOf(player.user)]);
	return { bio, look, ...numbers, favorites, discoteca, reputation: profile.reputation };
}
export type ProfilePage = Awaited<ReturnType<typeof profilePage>>;

// girae.io/@name, for anyone. the same undefined for a name nobody has, a private player and a banned one
export async function publicPage(handle: string) {
	const found = await UsersDB.getByHandle(cleanHandle(handle));
	if (!found) return undefined;
	const { user, profile } = found;
	const [{ discoteca, favorites, look, bio }, numbers] = await Promise.all([shownOf(user, profile), numbersOf(user)]);
	return { name: user.displayName, handle: user.handle!, face: faceOf(user.avatarUrl), shown: { bio, look, ...numbers, favorites, discoteca, reputation: profile.reputation } };
}

export async function settingsPage({ user }: Player) {
	const [platforms, blocked] = await Promise.all([UsersDB.getPlatforms(user.id), BlocksDB.count(user.id)]);
	return { blocked, messages: user.receiveMessages, chatFrom: user.chatFrom, platforms: platforms.filter((p) => p !== 'none'), isPrivate: user.privacyMode, drawsFull: user.notifyDrawsFull, handle: user.handle };
}
export type SettingsPage = Awaited<ReturnType<typeof settingsPage>>;

const BLOCKED_PER_PAGE = 30;
export async function blockedPage({ user }: Player, url: URL) {
	const at = Number(url.searchParams.get('pagina'));
	const query = (url.searchParams.get('q') ?? '').trim().slice(0, 100);
	const page = Number.isInteger(at) && at > 0 ? Math.min(at, 1000) : 1;
	const { rows, total } = await BlocksDB.list(user.id, { query, limit: BLOCKED_PER_PAGE, offset: (page - 1) * BLOCKED_PER_PAGE });
	return { query, rows: rows.map(({ id, name, avatarUrl, at }) => ({ id, name, face: faceOf(avatarUrl), at })), page, pages: Math.max(1, Math.ceil(total / BLOCKED_PER_PAGE)) };
}
export type BlockedPage = Awaited<ReturnType<typeof blockedPage>>;

export async function editorPage(player: Player, url: URL) {
	const asked = url.searchParams.get('ver') ?? '';
	const tab: EditorTab = Object.hasOwn(EDITOR, asked) ? (asked as EditorTab) : 'fundo';
	const type = EDITOR[tab];
	const at = Number(url.searchParams.get('pagina'));
	const page = Number.isInteger(at) && at > 0 ? Math.min(at, 1000) : 1;
	const query = (url.searchParams.get('q') ?? '').trim().slice(0, 100);

	const [{ profile, discoteca, favorites, look, bio }, numbers] = await Promise.all([mine(player), numbersOf(player.user)]);
	const equipped = UsersDB.getEquippedItemIds(profile);
	const [{ rows, total }, worn] = await Promise.all([
		type ? VanitiesDB.listOwnedStoreItems(player.user.id, type, { query, limit: ITEMS_PER_PAGE, offset: (page - 1) * ITEMS_PER_PAGE, equippedId: tab === 'fundo' ? look.background?.id : equipped[type] }) : { rows: [], total: 0 },
		VanitiesDB.getStoreItemsByIds(Object.values(equipped).filter((id) => id !== null)),
	]);
	const item = (id: number | null) => {
		const found = worn.find((w) => w.id === id);
		return found ? { id: found.id, theme: found.theme } : null;
	};
	return {
		tab, type, query, discoteca, count: numbers.count, completed: numbers.completed.total, prestige: numbers.prestige, reputation: profile.reputation,
		items: { rows: rows.map(({ id, title, itemURL, theme }) => ({ id, title, itemURL, theme })), total, page, pages: Math.max(1, Math.ceil(total / ITEMS_PER_PAGE)) },
		saved: {
			design: item(equipped.profile), background: item(equipped.background), sticker: item(equipped.sticker),
			...favorites, bio, color: profile.favoriteColor, cardColor: profile.favoriteCardColor, backgroundColor: profile.profileBackgroundColor,
			emojis: !profile.hideProfileEmojis, cover: profile.replaceStickerWithCover,
			pageColor: look.color, pageFont: look.font, pageBackground: look.background, pageStickers: look.stickers,
		},
	};
}
export type EditorPage = Awaited<ReturnType<typeof editorPage>>;
