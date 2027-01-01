import { RankDB, type RankPosition } from '@girae/database/rank';
import { SettingsDB } from '@girae/database/settings';
import { UsersDB } from '@girae/database/users';
import { nameOf, RANKS, type Rank } from '../../landing/play/keys';
import { faceOf } from './draws';
import type { Player } from './resolve';

// what /beta/ranking shows, the same numbers as /rank
export const RANK_PER_PAGE = 10;

const LISTS = {
	cards: [RankDB.getTopByCardCount, RankDB.getCardCountPosition],
	moedas: [RankDB.getTopByCoins, RankDB.getCoinsPosition],
	reputacao: [RankDB.getTopByReputation, RankDB.getReputationPosition],
	prestigio: [RankDB.getTopByPrestige, RankDB.getPrestigePosition],
	cativeiros: [RankDB.getTopByCativeiroCount, RankDB.getCativeiroCountPosition],
} as const;

type Entry = { userId: number; displayName: string; privacyMode: boolean; value: number; total: number; card?: string };

async function entriesOf(rank: Rank, offset: number): Promise<Entry[]> {
	// the bot needs the platform to mention people. here nobody is
	if (rank !== 'maior') return LISTS[rank][0]('web', RANK_PER_PAGE, offset);
	return (await RankDB.getTopByCativeiro('web', RANK_PER_PAGE, offset)).map((e) => ({ ...e, value: e.count, card: e.cardName }));
}

export async function rankingPage({ id }: Player['user'], url: URL) {
	const prestige = await SettingsDB.isPrestigeEnabled();
	const ranks = RANKS.filter((r) => r !== 'prestigio' || prestige);
	const rank = ranks.find((r) => r === url.searchParams.get('de')) ?? 'cards';
	const asked = Number(url.searchParams.get('pagina'));
	const page = Number.isInteger(asked) && asked > 0 ? Math.min(asked, 100_000) : 1;
	const [entries, position] = await Promise.all([
		entriesOf(rank, (page - 1) * RANK_PER_PAGE),
		(rank === 'maior' ? RankDB.getCativeiroPosition : LISTS[rank][1])(id) as Promise<RankPosition | undefined>,
	]);
	const ids = [...new Set(entries.map((e) => e.userId))];
	const [people, visible] = await Promise.all([UsersDB.getUsersByIds(ids), UsersDB.getVisibleAmong(id, ids)]);
	const total = entries[0]?.total ?? position?.total ?? 0;
	return {
		ranks, rank, page, pages: Math.max(1, Math.ceil(total / RANK_PER_PAGE)),
		// someone private is only a name, without the id
		rows: entries.map((e, i) => ({
			place: (page - 1) * RANK_PER_PAGE + i + 1, id: visible.includes(e.userId) ? e.userId : undefined, name: nameOf({ id: e.userId, displayName: e.displayName }), value: e.value, card: e.card, isMe: e.userId === id,
			face: e.privacyMode && e.userId !== id ? null : faceOf(people.find((p) => p.id === e.userId)?.avatarUrl ?? ''),
		})),
		mine: position && { place: position.rank, value: position.value, page: Math.ceil(position.rank / RANK_PER_PAGE) },
	};
}
export type RankingPage = Awaited<ReturnType<typeof rankingPage>>;
