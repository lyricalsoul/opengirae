export const DEFAULT_BACKGROUND_URL = "https://i.pinimg.com/1200x/af/91/1b/af911b8119ee0cc0d44c031be361a802.jpg";

export const DEFAULT_AVATAR_URL = "https://www.gravatar.com/avatar/000000000000000000000000000000?d=mp&s=400";

// the generator's names. the default design isn't one of them
export const PROFILE_THEMES = ['flip3d_profile', 'letreiro_profile', 'frase_profile', 'ficha_profile', 'indice_profile', 'galeria_profile', 'ausente_profile', 'online_profile', 'conversa_profile', 'estrada_profile'] as const;
export type ProfileTheme = (typeof PROFILE_THEMES)[number];

export const MAX_BIO_LENGTH = 100;
// a photo uploaded on the site. the browser cuts it down to `side` before sending
export const PHOTO = { maxMb: 5, minSide: 200, side: 512, perDay: 5 } as const;
// what a new player has. the site shows it as no bio, since it's about a command
export const DEFAULT_BIO = "Eu ainda não defini minha bio usando /bio!";

// the player guide on the website shows these numbers too
export const STARTING_DRAWS = 24;
export const DRAWS_PER_HOUR = 2;
export const MONTHLY_STREAK_DRAWS = 2;
// how many accounts one player can connect to pool their draws, counting the one they are using
export const MAX_CONNECTED_ACCOUNTS = 5;
// each one is a message to someone else's private chat
export const CONNECT_REQUESTS_PER_DAY = 5;
export const MAX_ITEMS_PER_TRADE_SIDE = 3;
export const MIN_PIX_COINS = 1000;
// the discoteca's place among the category ids, in /girar and in a batch
export const DISCOTECA_CATEGORY_ID = -1;
export const DISCOTECA_GENRES_ON_DRAW = 3; // of albums, and as many of singles
export const REFUND_WINDOW_MS = 60 * 60 * 1000;
export const DRAW_TIMEOUT_SECONDS = 15 * 60;
export const TRADE_TIMEOUT_SECONDS = 30 * 60;
// one of each a day, in this order
export const GIRO_PACKAGE_TIERS = [
  { giros: 10, price: 10000 },
  { giros: 15, price: 20000 },
  { giros: 20, price: 30000 },
  { giros: 25, price: 40000 },
  { giros: 30, price: 50000 },
] as const;

export const CARD_DISCARD_REWARDS: Record<string, number> = {
  Comum: 100,
  Raro: 250,
  Lendário: 500,
};

// shared by the preview and the actual credit, so they can't drift apart
export function calculateCardDiscardReward(rarityName: string, quantity: number, incomeInflationRate: number): number {
  return Math.round((CARD_DISCARD_REWARDS[rarityName] ?? 0) * quantity * incomeInflationRate);
}

// bonus over what the same cards would earn discarded individually - rewards finishing the set.
export const SUBCATEGORY_COMPLETION_BONUS_MULTIPLIER = 1.5;

// the weekly wanted card, /procurase
export const WANTED_REWARD = 100_000;
export const WANTED_MAX_COPIES = 5;

// a website login, counted from when it was made: using it doesn't extend it
export const PLAYER_SESSION_DAYS = 30;
