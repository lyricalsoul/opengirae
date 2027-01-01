// cards and the discoteca number their things apart, so in an address a `d` says which one it is: 344, d12
export type Kind = 'cards' | 'discoteca';

export const keyOf = (kind: Kind, id: number) => `${kind === 'discoteca' ? 'd' : ''}${id}`;

export function parseKey(key: string): { kind: Kind; id: number } | undefined {
	const [, d, id] = /^(d?)([1-9]\d{0,8})$/.exec(key) ?? [];
	return id ? { kind: d ? 'discoteca' : 'cards', id: Number(id) } : undefined;
}

// background, the color of a big title on it, and of small text, for the categories in order. white is too weak for small text on pink and blue
export const HUES = [
	['#ff2e88', '#fff', '#120e16'],
	['#33e6da', '#120e16', '#120e16'],
	['#ffc530', '#120e16', '#120e16'],
	['#5b86ff', '#fff', '#120e16'],
	['#ff7a45', '#120e16', '#120e16'],
] as const;
export const EVENT = ['#120e16', '#fff', '#fff'] as const;
export const hueOf = (place: number) => (place < 0 ? EVENT : HUES[place % HUES.length]!);

// a card in the size a list shows it. videos and pictures from anywhere else stay as they are
export function thumbOf(url: string): string {
	const [, file] = /^https:\/\/cdn\.girae\.io\/cards\/([0-9a-f-]{36}\.webp)$/.exec(url) ?? [];
	if (file) return `/api/thumb/${file}`;
	return /^https:\/\/[\w-]+\.mzstatic\.com\//.test(url) ? url.replace(/\/\d+x\d+bb\.(\w+)$/, '/360x360bb.$1') : url;
}

// the parts of the store with a page, by their address, and what each one sells
export const STORE = { fundos: 'background', stickers: 'sticker', visuais: 'profile' } as const;
// a favorite, as the profile and its editor show it
export type Favorite = { id: number; name: string; by: string | null; imageUrl: string | null };
// the editor's tabs by their address, and what each one lists. the ones with `card-` are for the picture in the chats
export const EDITOR = {
	fundo: 'background', cor: null, letra: null, stickers: 'sticker', favoritos: null, bio: null,
	'card-visual': 'profile', 'card-fundo': 'background', 'card-sticker': 'sticker', 'card-cores': null,
} as const;
export type EditorTab = keyof typeof EDITOR;

// black or white, whichever reads better on a color
export function inkOn(hex: string): string {
	const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)) as [number, number, number];
	return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.19 ? '#120e16' : '#fff';
}
// the market's tabs with an address of their own. without one it's what fits the player
export const MARKET_TABS = ['propostas', 'anuncios', 'leiloes', 'anunciar'] as const;
export type MarketTab = (typeof MARKET_TABS)[number];
export const isMarketTab = (name: string): name is MarketTab => MARKET_TABS.some((t) => t === name);

// the rankings by their address, in the order of the tabs
export const RANKS = ['cards', 'moedas', 'reputacao', 'prestigio', 'cativeiros', 'maior'] as const;
export type Rank = (typeof RANKS)[number];

export type StoreSection = keyof typeof STORE;
export const isStoreSection = (name: string): name is StoreSection => Object.hasOwn(STORE, name);

// some names have only characters that don't show, and then the player is a number
export const nameOf = ({ id, displayName }: { id: number; displayName: string }) => (/[\p{L}\p{N}\p{P}\p{S}]/u.test(displayName.replace(/[\u115f\u1160\u2800\u3164\uffa0]/g, '')) ? displayName : `#${id}`);
