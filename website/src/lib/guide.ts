import { fill, type Locale } from '@girae/i18n';
import type * as en from '@girae/i18n/en/guide/index';
import type * as pt from '@girae/i18n/pt/guide/index';
import {
	ANTI_SNIPE_EXTENSION_MS,
	ANTI_SNIPE_WINDOW_MS,
	AUCTION_DURATION_MS,
	CAP_MULTIPLIER,
	MAX_AUCTIONS_PER_DAY,
	RELIST_COOLDOWN_MS
} from '@girae/database/auctionRules';
import { MAX_FOLDER_ITEMS, MAX_FOLDERS } from '@girae/database/folderRules';
import { ASCENSION_ANSWER_HOURS, ASCENSION_WAIT_DAYS, POINTS_FOR_FIRST } from '@girae/database/prestigeRules';
import { LISTING_DAYS, MAX_LISTING_OPTIONS, MAX_OPEN_LISTINGS, OFFER_DAYS } from '@girae/database/tradeRules';
import {
	DRAW_TIMEOUT_SECONDS,
	DRAWS_PER_HOUR,
	GIRO_PACKAGE_TIERS,
	MAX_CONNECTED_ACCOUNTS,
	MAX_ITEMS_PER_TRADE_SIDE,
	MIN_PIX_COINS,
	MONTHLY_STREAK_DRAWS,
	REFUND_WINDOW_MS,
	STARTING_DRAWS,
	TRADE_TIMEOUT_SECONDS,
	WANTED_MAX_COPIES,
	WANTED_REWARD
} from '@girae/database/constants';

const MINUTE = 60_000;

// the bot runs on these same constants, so the guide can't fall behind
const NUMBERS = {
	drawLimit: STARTING_DRAWS,
	drawsPerHour: DRAWS_PER_HOUR,
	maxAccounts: MAX_CONNECTED_ACCOUNTS,
	monthlyDraws: MONTHLY_STREAK_DRAWS,
	packages: GIRO_PACKAGE_TIERS.length,
	minPix: MIN_PIX_COINS,
	refundMinutes: REFUND_WINDOW_MS / MINUTE,
	drawMinutes: DRAW_TIMEOUT_SECONDS / 60,
	tradeLimit: MAX_ITEMS_PER_TRADE_SIDE,
	tradeMinutes: TRADE_TIMEOUT_SECONDS / 60,
	capTimes: CAP_MULTIPLIER,
	auctionHours: AUCTION_DURATION_MS / (60 * MINUTE),
	relistMinutes: RELIST_COOLDOWN_MS / MINUTE,
	auctionsPerDay: MAX_AUCTIONS_PER_DAY,
	lastMinutes: ANTI_SNIPE_WINDOW_MS / MINUTE,
	extraMinutes: ANTI_SNIPE_EXTENSION_MS / MINUTE,
	wantedCopies: WANTED_MAX_COPIES,
	wantedReward: WANTED_REWARD,
	listingDays: LISTING_DAYS,
	listingOptions: MAX_LISTING_OPTIONS,
	maxListings: MAX_OPEN_LISTINGS,
	offerDays: OFFER_DAYS,
	maxFolders: MAX_FOLDERS,
	folderItems: MAX_FOLDER_ITEMS,
	answerHours: ASCENSION_ANSWER_HOURS,
	waitDays: ASCENSION_WAIT_DAYS,
	firstPoints: POINTS_FOR_FIRST
};

export type SectionId = keyof typeof pt;
export type Message = { from: string; text: string; buttons: readonly string[] };
export type Section = {
	title: string;
	before: readonly string[];
	steps: readonly string[];
	tabs: readonly { command: string; name: string; text: string }[];
	after: readonly string[];
	chat?: { messages: readonly Message[]; meaning: string };
};

// the order a new player meets things
const ORDER: SectionId[] = ['start', 'draw', 'accounts', 'coins', 'collections', 'wish', 'folder', 'trade', 'market', 'sell', 'bid', 'wanted', 'app', 'cativeiro', 'discoteca', 'profile', 'prestige', 'help'];

// what is still switched off stays out of the guide
export const guideSections = (texts: typeof pt | typeof en, locale: Locale, { market, prestige }: { market: boolean; prestige: boolean }): (Section & { id: SectionId })[] => {
	const numbers = Object.fromEntries(Object.entries(NUMBERS).map(([name, n]) => [name, n.toLocaleString(locale)]));
	const withNumbers = (text: string) => (fill as (text: string, values: typeof numbers) => string)(text, numbers);
	const hiddenTab = market ? 'leilao' : 'trocas';
	return ORDER.filter((id) => (market || id !== 'market') && (prestige || id !== 'prestige')).map((id) => {
		const section: Section = texts[id];
		return {
			...section,
			id,
			before: section.before.map(withNumbers),
			steps: section.steps.map(withNumbers),
			tabs: section.tabs.filter((tab) => tab.command !== hiddenTab),
			after: section.after.map(withNumbers),
			chat: section.chat && {
				messages: section.chat.messages.map((message) => ({ ...message, text: withNumbers(message.text) })),
				meaning: withNumbers(section.chat.meaning)
			}
		};
	});
};

const KINDS = [
	['bold', /^\*\*(.+)\*\*$/],
	['code', /^`(.+)`$/],
	['italic', /^_(.+)_$/],
	['command', /^(\/[a-z]+)$/],
	['account', /^(@[a-z]+)$/]
] as const;

// the bot's own markdown, plus commands and telegram accounts
export const pieces = (text: string) =>
	text
		.split(/(\*\*.+?\*\*|`.+?`|(?<![\p{L}\d])_.+?_(?![\p{L}\d])|(?<![\p{L}\d/])[/@][a-z]+)/u)
		.filter(Boolean)
		.map((piece) => {
			for (const [kind, pattern] of KINDS) {
				const found = piece.match(pattern);
				if (found) return { kind, text: found[1]! };
			}
			return { kind: 'text' as const, text: piece };
		});
