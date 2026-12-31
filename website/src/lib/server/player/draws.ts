import { CardsDB } from '@girae/database/cards';
import { DISCOTECA_CATEGORY_ID, DRAWS_PER_HOUR } from '@girae/database/constants';
import { collectDaily, nextDaily } from '@girae/database/daily';
import { DiscotecaDB } from '@girae/database/discoteca';
import { offeredCategories } from '@girae/database/offered';
import { UsersDB } from '@girae/database/users';
import { askCommandeer, type OpenDraw, type SiteAnswer, type DrawAsk, type SiteCollection } from '@girae/common/queue/site';
import type { Player } from './resolve';

// what /beta/girar shows. commandeer makes the draws, and everything that is only reading comes from the database

type User = Player['user'];

const PEEKS = 5;
const LAST = 4;
// the page also works without knowing about an open draw: starting another one gives it back
const CURRENT_WAIT_MS = 2_500;

// the hosts player pictures are kept on. any other address shows the letter
export const faceOf = (url: string) => (/^https:\/\/cdn\.(girae\.io|discordapp\.com)\//.test(url) ? url : null);

// some names have only characters that don't show, and then the player is a number
export const nameOf = ({ id, displayName }: { id: number; displayName: string }) => (/[\p{L}\p{N}\p{P}\p{S}]/u.test(displayName.replace(/[\u115f\u1160\u2800\u3164\uffa0]/g, '')) ? displayName : `#${id}`);

export const purseOf = (user: User) => ({ left: Math.max(0, user.maxDraws - user.usedDraws), max: user.maxDraws, coins: user.coins, face: faceOf(user.avatarUrl) });

export type Purse = ReturnType<typeof purseOf>;

async function purse(userId: number) {
	const user = await UsersDB.getUserById(userId);
	return user && purseOf(user);
}

const isGenre = (c: SiteCollection) => c.entryType !== undefined;

async function progressOf(userId: number, collections: SiteCollection[]) {
	const genres = collections.filter(isGenre).map((c) => c.id);
	if (genres.length) {
		const { rows } = await DiscotecaDB.getGenreProgress(userId, { ids: genres, limit: genres.length });
		return Promise.all(rows.map(async (g) => ({ ...g, imageUrl: g.imageUrl ?? (await DiscotecaDB.getSampleCovers(1, g.id))[0]?.imageUrl ?? null })));
	}
	const ids = collections.map((c) => c.id);
	const [progress, samples] = await Promise.all([CardsDB.getCollectionProgress(userId, ids), CardsDB.getSampleCards('collection', ids, 1)]);
	return progress.map((p) => ({ ...p, imageUrl: p.imageUrl ?? samples.find((s) => s.groupId === p.id)?.imageUrl ?? null }));
}

async function withProgress(userId: number, open: OpenDraw) {
	const progress = new Map((await progressOf(userId, open.options)).map((p) => [p.id, p]));
	return {
		...open,
		options: open.options.map((o) => {
			const { imageUrl = null, owned = 0, total = 0, isGoal = false } = progress.get(o.id) ?? {};
			return { ...o, imageUrl, owned, total, isGoal };
		}),
	};
}

async function dress(userId: number, answer: SiteAnswer | undefined) {
	if (!answer) return { state: 'failed' as const };
	if (answer.state === 'open') return withProgress(userId, answer);
	if (answer.state !== 'drawn') return answer;
	const [progress] = await progressOf(userId, [answer.from]);
	return { ...answer, progress: progress && { owned: progress.owned, total: progress.total } };
}

// the answer and what is left after it
export async function play(userId: number, ask: DrawAsk) {
	const answer = await dress(userId, await askCommandeer(ask));
	return { answer, purse: await purse(userId) };
}

export async function daily(user: User) {
	const reward = await collectDaily(user);
	return { reward, purse: await purse(user.id) };
}

export async function drawPage({ user }: Player) {
	const { events, categories, discoteca } = await offeredCategories();
	const shown = [...events, ...categories];
	const [cards, covers, goals, genres, reward, last, current] = await Promise.all([
		CardsDB.getSampleCards('category', shown.map((c) => c.id), PEEKS),
		discoteca ? DiscotecaDB.getSampleCovers(PEEKS) : [],
		CardsDB.getGoalSubcategoryIdsForUser(user.id),
		DiscotecaDB.getGoalIds(user.id),
		nextDaily(user),
		CardsDB.getLastDrawn(user.id, LAST),
		askCommandeer({ do: 'current', userId: user.id }, CURRENT_WAIT_MS),
	]);
	const picture = ({ id, name, imageUrl }: { id: number; name: string; imageUrl: string }) => ({ id, name, imageUrl });
	return {
		name: user.displayName,
		purse: purseOf(user),
		perHour: DRAWS_PER_HOUR + user.drawRateLevel,
		daily: { coins: reward.coins, extraDraws: reward.extraDraws, streak: user.dailyStreak, collected: user.hasGottenDaily },
		hasFavorites: goals.length + genres.length > 0,
		last: last.map(picture),
		categories: [
			...shown.map((c) => ({
				id: c.id, name: c.name, square: false, cards: cards.filter((s) => s.groupId === c.id).map(picture),
				until: events.find((e) => e.id === c.id)?.eventEndsAt.getTime(),
			})),
			// an empty Discoteca would only say so after the click
			...(covers.length ? [{ id: DISCOTECA_CATEGORY_ID, name: 'Discoteca', square: true, cards: covers.map(picture), until: undefined }] : []),
		],
		open: current?.state === 'open' ? await withProgress(user.id, current) : null,
	};
}

export type DrawPage = Awaited<ReturnType<typeof drawPage>>;
export type Played = Awaited<ReturnType<typeof play>>;
