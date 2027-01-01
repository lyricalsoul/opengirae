import { canSend } from '@girae/database/reportRules';
import { SettingsDB } from '@girae/database/settings';
import { TradeBrowseDB } from '@girae/database/tradeBrowse';
import { UsersDB } from '@girae/database/users';
import { nameOf } from '../../landing/play/keys';
import { faceOf } from './draws';
import { pairOf } from './market';
import { numbersOf, shownOf } from './profile';
import type { Player } from './resolve';

// what /beta/jogador shows. undefined is the same for a player who isn't there, is private or banned, or when one blocked the other

type User = Player['user'];

export async function playerPage(me: User, id: number) {
	const found = await UsersDB.getVisible(me.id, id);
	if (!found) return undefined;
	const { user, profile } = found;
	const trades = await SettingsDB.isTradeMarketEnabled();
	const [{ discoteca, favorites, look, bio }, numbers, pair] = await Promise.all([shownOf(user, profile), numbersOf(user), trades ? pairOf(me.id, user.id) : null]);
	return {
		id: user.id, name: nameOf(user), handle: user.handle, face: faceOf(user.avatarUrl), pair, gaveReputation: me.hasGivenRepToday, writing: canSend(me, user),
		shown: { bio, look, ...numbers, favorites, discoteca, reputation: profile.reputation },
	};
}
export type PlayerPage = NonNullable<Awaited<ReturnType<typeof playerPage>>>;

// giving cards. the list itself is asked for as it's scrolled, in telegram.players.cards
export async function giftPage(me: User, id: number) {
	const found = await UsersDB.getVisible(me.id, id);
	if (!found) return undefined;
	const { total } = await TradeBrowseDB.getItems({ owned: me.id }, { wishedBy: id, onlyWished: true, onlyCards: true, limit: 1, offset: 0 });
	return { id, name: nameOf(found.user), writing: canSend(me, found.user), wished: total > 0 };
}
export type GiftPage = NonNullable<Awaited<ReturnType<typeof giftPage>>>;
