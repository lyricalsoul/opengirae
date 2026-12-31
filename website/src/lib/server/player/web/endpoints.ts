import { randomInt } from 'node:crypto';
import { error, warn } from '@girae/common/logger';
import { sendMail } from '@girae/common/mail';
import { codeMail } from '@girae/common/webAccountMail';
import { cleanHandle, handleProblem } from '@girae/database/handleRules';
import { PlayerSessionsDB } from '@girae/database/playerSessions';
import { UsersDB } from '@girae/database/users';
import { CODE_LENGTH, cleanWebName, normalizeEmail } from '@girae/database/webAccountRules';
import { WebAccountsDB, type WebAccount } from '@girae/database/webAccounts';
import { toLocale } from '@girae/i18n';
import { faceOf } from '../draws';
import { cookieToken, setSessionCookie } from '../request';
import { answer, dropToken, hashOf, identify, keepToken, newToken, readBody, readToken, signUpsOpen, webAccountsReady, type Event } from './request';
import { describeDevice, keyed } from './signals';

const BAD_REQUEST = () => answer({ state: 'invalid' }, 400);
const CLOSED = () => answer({ state: 'closed' }, 404);

// the code alone has a million values, so its hash is also about the browser it was sent for
const codeHash = (token: string, code: string) => keyed('code', `${hashOf(token)}:${code}`);

const show = async (cardId: number | null) => (cardId === null ? undefined : await WebAccountsDB.cardToShow(cardId));

// nothing thrown in here may reach the browser, or the log: drizzle's errors carry the email in their parameters
function guarded(what: string, run: (event: Event) => Promise<Response>) {
	return async (event: Event): Promise<Response> => {
		try {
			return await run(event);
		} catch (e) {
			const cause = (e as { cause?: { code?: unknown } } | undefined)?.cause?.code;
			error('web-account', `${what} failed: ${e instanceof Error ? e.name : 'unknown'}${typeof cause === 'string' ? ` ${cause}` : ''}`);
			return answer({ state: 'failed' }, 500);
		}
	};
}

// the first draw, before there is an account. the card is chosen and kept here, and the browser gets its picture and a random token
export const drawFirstCard = guarded('first card', async (event) => {
	const body = await readBody(event);
	if (!body) return BAD_REQUEST();
	// before anything that tells people apart: while this is off, nobody gets a cookie
	if (!(await signUpsOpen())) return CLOSED();
	const signals = identify(event, body);
	if (!signals) return BAD_REQUEST();

	const held = readToken(event, 'card');
	const token = newToken();
	const drawn = await WebAccountsDB.firstCard(hashOf(token), signals, held && hashOf(held));
	if (!('cardId' in drawn)) return answer({ state: drawn.state }, drawn.state === 'limit' ? 429 : 503);
	if (drawn.state === 'drawn') keepToken(event, 'card', token);
	return answer({ state: 'drawn', card: await show(drawn.cardId) });
});

// the answer is the same whether or not the email has an account
export const requestCode = guarded('code', async (event) => {
	const body = await readBody(event);
	if (!body) return BAD_REQUEST();
	if (!webAccountsReady()) return CLOSED();
	const email = typeof body.email === 'string' ? normalizeEmail(body.email) : null;
	if (!email) return answer({ state: 'bad_email' }, 400);
	const signals = identify(event, body);
	if (!signals) return BAD_REQUEST();

	const token = newToken();
	const code = String(randomInt(10 ** CODE_LENGTH)).padStart(CODE_LENGTH, '0');
	const asked = await WebAccountsDB.requestCode(hashOf(token), email, codeHash(token, code), signals.network);
	if (asked !== 'ok') return answer({ state: asked }, 429);
	keepToken(event, 'code', token);

	const language = toLocale(typeof body.language === 'string' ? body.language : null);
	const sent = await sendMail(codeMail(email, language, code), `web-code:${hashOf(token)}`);
	return sent === 'sent' ? answer({ state: 'sent' }) : answer({ state: 'not_sent' }, 502);
});

function readHandle(body: Record<string, unknown>): string | undefined {
	const handle = typeof body.handle === 'string' ? cleanHandle(body.handle) : '';
	return handleProblem(handle) ? undefined : handle;
}

async function enter(event: Event, account: Pick<WebAccount, 'id' | 'status'>): Promise<Response> {
	if (account.status === 'approved') {
		const session = await PlayerSessionsDB.create('web', account.id);
		if (session) {
			const previous = cookieToken(event);
			if (previous) await PlayerSessionsDB.end(previous);
			setSessionCookie(event, session);
			const pending = readToken(event, 'pending');
			if (pending) await WebAccountsDB.endPending(hashOf(pending));
			dropToken(event, 'pending');
			// the rest is only there the first time
			const first = await WebAccountsDB.welcome(account.id);
			return answer({ state: 'in', ...(first && { card: await show(first.cardId), me: { name: first.name, handle: first.handle, face: faceOf(first.avatarUrl) } }) });
		}
		// /unlink and the deletion of an account can leave the request without its player
		warn('web-account', `approved account ${account.id} has no player`);
		return answer({ state: 'failed' }, 500);
	}
	const token = newToken();
	await WebAccountsDB.startPending(hashOf(token), account.id);
	keepToken(event, 'pending', token);
	return answer({ state: account.status });
}

export const checkCode = guarded('code check', async (event) => {
	const body = await readBody(event);
	const code = typeof body?.code === 'string' ? body.code.replace(/\s/g, '') : '';
	if (!body || !new RegExp(`^\\d{${CODE_LENGTH}}$`).test(code)) return BAD_REQUEST();
	if (!webAccountsReady()) return CLOSED();
	const token = readToken(event, 'code');
	if (!token) return answer({ state: 'gone' }, 410);

	const checked = await WebAccountsDB.checkCode(hashOf(token), codeHash(token, code));
	if (checked.state === 'gone') return answer({ state: 'gone' }, 410);
	if (checked.state === 'wrong') return answer(checked, 403);

	const account = await WebAccountsDB.signIn(hashOf(token));
	if (account) {
		dropToken(event, 'code');
		return enter(event, account);
	}
	return (await signUpsOpen()) ? answer({ state: 'new' }) : CLOSED();
});

// while an @ is typed. only for someone who has just checked their email, or anyone could ask which ones are taken
export const checkHandle = guarded('@ check', async (event) => {
	const body = await readBody(event);
	if (!body) return BAD_REQUEST();
	if (!(await signUpsOpen())) return CLOSED();
	const token = readToken(event, 'code');
	if (!token || !(await WebAccountsDB.canSignUp(hashOf(token)))) return answer({ state: 'unverified' }, 410);
	const handle = readHandle(body);
	if (!handle) return answer({ state: 'bad_handle' }, 400);
	const others = await UsersDB.suggestHandles(handle);
	return answer(others ? { state: 'taken', others } : { state: 'free' });
});

export const signUp = guarded('sign-up', async (event) => {
	const body = await readBody(event);
	if (!body) return BAD_REQUEST();
	if (!(await signUpsOpen())) return CLOSED();
	const signals = identify(event, body);
	if (!signals) return BAD_REQUEST();
	const displayName = typeof body.name === 'string' && body.name.length <= 200 ? cleanWebName(body.name) : null;
	if (!displayName) return answer({ state: 'bad_name' }, 400);
	if (body.adult !== true) return answer({ state: 'too_young' }, 400);
	const handle = readHandle(body);
	if (!handle) return answer({ state: 'bad_handle' }, 400);
	const token = readToken(event, 'code');
	if (!token) return answer({ state: 'unverified' }, 410);

	const card = readToken(event, 'card');
	const language = toLocale(typeof body.language === 'string' ? body.language : null);
	const made = await WebAccountsDB.create(hashOf(token), { displayName, handle, language, device: describeDevice(event.request.headers.get('user-agent')) }, signals, card && hashOf(card));
	if (made.state === 'limit') return answer({ state: 'limit' }, 429);
	if (made.state === 'taken') return answer({ state: 'taken', others: await UsersDB.suggestHandles(handle) ?? [] }, 409);
	dropToken(event, 'code');
	if (made.state !== 'created') return answer({ state: made.state }, made.state === 'exists' ? 409 : 410);
	dropToken(event, 'card');
	return enter(event, { id: made.accountId, status: 'pending' });
});

// how the request is going. once it's approved this is also what lets them in, without another code
export const readStatus = guarded('status', async (event) => {
	const body = await readBody(event);
	if (!body) return BAD_REQUEST();
	const token = readToken(event, 'pending');
	const account = token && (await WebAccountsDB.findPending(hashOf(token)));
	if (!account) {
		if (token) dropToken(event, 'pending');
		return answer({ state: 'signed_out' });
	}
	if (account.status === 'approved') return enter(event, account);
	return answer({ state: account.status, name: account.displayName, handle: account.handle, email: account.email, card: await show(account.firstCardId) });
});

export const leave = guarded('leaving', async (event) => {
	if (!(await readBody(event))) return BAD_REQUEST();
	const token = readToken(event, 'pending');
	if (token) await WebAccountsDB.endPending(hashOf(token));
	dropToken(event, 'pending');
	return answer({ state: 'signed_out' });
});
