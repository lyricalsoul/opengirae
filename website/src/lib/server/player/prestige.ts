import { CardsDB } from '@girae/database/cards';
import { accountPoints, isEmpty, PrestigeDB, upgradeLevels, type AscensionAccount } from '@girae/database/prestige';
import { ASCENSION_WAIT_DAYS, pointsFor } from '@girae/database/prestigeRules';
import { VanitiesDB } from '@girae/database/vanities';
import type { Player } from './resolve';

// prestige, in /app and in /beta/loja/prestigio. only reading: the rest is in telegram.prestige

type User = Player['user'];

const DAY_MS = 86_400_000;
// how long the page still says that the last try ended without ascending
const SAID_FOR_MS = 2 * DAY_MS;

export async function prestigeShop(user: User) {
	const [designs, owned, boosted] = await Promise.all([PrestigeDB.listDesigns(), VanitiesDB.getBoughtItemIds(user.id), user.boostedSubcategoryId ? CardsDB.getSubcategory(user.boostedSubcategoryId) : undefined]);
	return {
		prestige: user.prestige,
		maxDraws: user.maxDraws,
		levels: upgradeLevels(user),
		designs: designs.map(({ id, title, description, itemURL, prestigePrice }) => ({ id, title, description, itemURL, price: prestigePrice!, owned: owned.includes(id) })),
		boosted: boosted ? { id: boosted.id, name: boosted.name, imageUrl: boosted.imageUrl } : null,
	};
}
export type PrestigeShop = Awaited<ReturnType<typeof prestigeShop>>;

const KINDS = ['cards', 'collections', 'entries', 'coins'] as const;

function lossesOf(accounts: AscensionAccount[]) {
	return KINDS.flatMap((kind) => {
		const piles = accounts.map((a) => (kind === 'coins' ? { count: a.coins, points: a.coins } : a[kind]));
		const count = piles.reduce((sum, p) => sum + p.count, 0);
		return count ? [{ kind, count, points: piles.reduce((sum, p) => sum + p.points, 0) }] : [];
	});
}

// which step of ascending this player is at. always read from the database, so a refresh or another tab shows the same
export async function ascensionOf(user: User) {
	const last = await PrestigeDB.getLatest(user.id);
	const members = last ? await PrestigeDB.getMembers(last.id) : [];
	const now = Date.now();

	if (last?.status === 'waiting' && last.expiresAt.getTime() > now) {
		return {
			state: 'waiting' as const, id: last.id, promised: last.promised, until: last.expiresAt.getTime(),
			members: members.map((m) => ({ id: m.id, name: m.displayName, is: m.id === user.id ? ('you' as const) : !m.asked ? ('empty' as const) : m.acceptedAt ? ('accepted' as const) : ('waiting' as const) })),
		};
	}
	const again = (user.ascendedAt?.getTime() ?? 0) + ASCENSION_WAIT_DAYS * DAY_MS;
	// one they asked for ends before it expires. later than that, it was another account that asked
	if (last?.status === 'done' && user.ascendedAt && user.ascendedAt <= last.expiresAt && again > now) {
		return { state: 'done' as const, received: last.received ?? 0, again, accounts: members.filter((m) => m.asked).length };
	}

	const { accounts, points, prestige, refusal } = await PrestigeDB.preview(user.id);
	const progress = { points, prestige, missing: pointsFor(prestige + 1) - points, part: (points - pointsFor(prestige)) / (pointsFor(prestige + 1) - pointsFor(prestige)) };
	if (refusal) {
		const other = 'userId' in refusal && refusal.userId !== user.id ? accounts.find((a) => a.id === refusal.userId) : undefined;
		return { state: 'no' as const, ...progress, reason: refusal.reason, until: refusal.reason === 'recent' ? refusal.until.getTime() : undefined, other: other && { id: other.id, name: other.displayName } };
	}
	const status = last?.status === 'waiting' ? 'expired' : last?.status;
	const stopped = members.find((m) => (status === 'refused' ? m.id === last!.refusedBy : !m.acceptedAt));
	const ended = last && last.expiresAt.getTime() + SAID_FOR_MS > now && (status === 'refused' || status === 'expired' || status === 'changed') ? { status, name: stopped?.displayName ?? '?' } : undefined;
	return {
		state: 'can' as const, ...progress, ended,
		losses: lossesOf(accounts),
		accounts: accounts.map((a) => ({ id: a.id, name: a.displayName, cards: a.cards.count, points: accountPoints(a), is: a.id === user.id ? ('you' as const) : isEmpty(a) ? ('empty' as const) : ('asked' as const) })),
	};
}
export type AscensionState = Awaited<ReturnType<typeof ascensionOf>>;
export type StepOf<S extends AscensionState['state']> = Extract<AscensionState, { state: S }>;
