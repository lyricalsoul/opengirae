// how a player's page on the site looks. their picture in the chats is apart. no db here, the browser uses it too
export const PAGE_FONTS = ['girae', 'gordinha', 'revista', 'gotica', 'placa', 'pixel', 'cartaz', 'caneta'] as const;
export type PageFont = (typeof PAGE_FONTS)[number];
export const MAX_PAGE_STICKERS = 20;
// in percents of the part's width, and how far its middle can go
export const STICKER_SIZE = { min: 8, max: 90 };
export const STICKER_PLACE = { min: -10, max: 110 };

// a computer shows the two parts side by side and a phone one under the other, so a sticker is placed in one of them
export type PagePart = 'panel' | 'wall';
// `card` is the favorite card, whichever it is
export type PlacedSticker = { id: number | 'card'; on: PagePart; x: number; y: number; size: number; turn: number };
// no color is the favorite one, no background is only the color
export type PageStyle = { color?: string; font?: PageFont; backgroundId?: number | null; stickers?: PlacedSticker[] };
