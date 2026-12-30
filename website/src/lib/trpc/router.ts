import { t } from '$lib/trpc/t';
import { usersRouter } from '$lib/trpc/routes/users';
import { itemsRouter } from '$lib/trpc/routes/items';
import { statsRouter } from '$lib/trpc/routes/stats';
import { categoriesRouter } from '$lib/trpc/routes/categories';
import { cardsRouter } from '$lib/trpc/routes/cards';
import { eventsRouter } from '$lib/trpc/routes/events';
import { raritiesRouter } from '$lib/trpc/routes/rarities';
import { auctionsRouter } from '$lib/trpc/routes/auctions';
import { telegramAuctionsRouter } from '$lib/trpc/routes/telegram/auctions';
import { telegramCardsRouter } from '$lib/trpc/routes/telegram/cards';
import { telegramFoldersRouter } from '$lib/trpc/routes/telegram/folders';
import { telegramDiscotecaRouter } from '$lib/trpc/routes/telegram/discoteca';
import { telegramStoreRouter } from '$lib/trpc/routes/telegram/store';
import { telegramInventoryRouter } from '$lib/trpc/routes/telegram/inventory';
import { telegramStorefrontRouter } from '$lib/trpc/routes/telegram/storefront';
import { telegramWantedRouter } from '$lib/trpc/routes/telegram/wanted';
import { telegramTradesRouter } from '$lib/trpc/routes/telegram/trades';
import { telegramDrawsRouter } from '$lib/trpc/routes/telegram/draws';
import { telegramPrestigeRouter } from '$lib/trpc/routes/telegram/prestige';
import { telegramNoticesRouter } from '$lib/trpc/routes/telegram/notices';

import { promoCodesRouter } from '$lib/trpc/routes/promoCodes';
import { economyRouter } from '$lib/trpc/routes/economy';
import { settingsRouter } from '$lib/trpc/routes/settings';
import { webAccountsRouter } from '$lib/trpc/routes/webAccounts';

export const router = t.router({
	users: usersRouter,
	items: itemsRouter,
	stats: statsRouter,
	categories: categoriesRouter,
	cards: cardsRouter,
	events: eventsRouter,
	rarities: raritiesRouter,
	auctions: auctionsRouter,
	promoCodes: promoCodesRouter,
	economy: economyRouter,
	settings: settingsRouter,
	webAccounts: webAccountsRouter,
	telegram: t.router({
		cards: telegramCardsRouter,
		folders: telegramFoldersRouter,
		discoteca: telegramDiscotecaRouter,
		store: telegramStoreRouter,
		inventory: telegramInventoryRouter,
		storefront: telegramStorefrontRouter,
		wanted: telegramWantedRouter,
		auctions: telegramAuctionsRouter,
		trades: telegramTradesRouter,
		prestige: telegramPrestigeRouter,
		draws: telegramDrawsRouter,
		notices: telegramNoticesRouter,
	}),
});

export const createCaller = t.createCallerFactory(router);

export type Router = typeof router;
