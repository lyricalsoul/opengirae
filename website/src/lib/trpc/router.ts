import { t } from '#lib/trpc/t.ts';
import { usersRouter } from '#lib/trpc/routes/users.ts';
import { itemsRouter } from '#lib/trpc/routes/items.ts';
import { statsRouter } from '#lib/trpc/routes/stats.ts';
import { categoriesRouter } from '#lib/trpc/routes/categories.ts';
import { cardsRouter } from '#lib/trpc/routes/cards.ts';
import { eventsRouter } from '#lib/trpc/routes/events.ts';
import { raritiesRouter } from '#lib/trpc/routes/rarities.ts';
import { auctionsRouter } from '#lib/trpc/routes/auctions.ts';
import { telegramAuctionsRouter } from '#lib/trpc/routes/telegram/auctions.ts';
import { telegramCardsRouter } from '#lib/trpc/routes/telegram/cards.ts';
import { telegramFoldersRouter } from '#lib/trpc/routes/telegram/folders.ts';
import { telegramDiscotecaRouter } from '#lib/trpc/routes/telegram/discoteca.ts';
import { telegramStoreRouter } from '#lib/trpc/routes/telegram/store.ts';
import { telegramInventoryRouter } from '#lib/trpc/routes/telegram/inventory.ts';
import { telegramStorefrontRouter } from '#lib/trpc/routes/telegram/storefront.ts';
import { telegramWantedRouter } from '#lib/trpc/routes/telegram/wanted.ts';
import { telegramTradesRouter } from '#lib/trpc/routes/telegram/trades.ts';
import { telegramDrawsRouter } from '#lib/trpc/routes/telegram/draws.ts';
import { telegramPrestigeRouter } from '#lib/trpc/routes/telegram/prestige.ts';
import { telegramNoticesRouter } from '#lib/trpc/routes/telegram/notices.ts';

import { promoCodesRouter } from '#lib/trpc/routes/promoCodes.ts';
import { economyRouter } from '#lib/trpc/routes/economy.ts';
import { settingsRouter } from '#lib/trpc/routes/settings.ts';
import { reportsRouter } from '#lib/trpc/routes/reports.ts';
import { chatRouter } from '#lib/trpc/routes/chat.ts';
import { telegramChatRouter } from '#lib/trpc/routes/telegram/chat.ts';
import { telegramPlayersRouter } from '#lib/trpc/routes/telegram/players.ts';
import { webAccountsRouter } from '#lib/trpc/routes/webAccounts.ts';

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
	reports: reportsRouter,
	chat: chatRouter,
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
		players: telegramPlayersRouter,
		chat: telegramChatRouter,
	}),
});

export const createCaller = t.createCallerFactory(router);

export type Router = typeof router;
