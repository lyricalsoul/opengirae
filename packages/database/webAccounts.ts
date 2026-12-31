import { and, desc, eq, gt, inArray, isNull, sql, type SQL } from "drizzle-orm";
import { db } from "./index";
import { maybeTransaction, type DrizzleClient } from "./decorators";
import { CardsDB } from "./cards";
import { GachaLogic } from "./gacha";
import { UsersDB } from "./users";
import { cards, rarities } from "./schemas/cards";
import { linkedAccounts, users } from "./schemas/users";
import { webAccounts, webAccountSignals, webFirstCards, webLoginCodes, webPendingSessions } from "./schemas/webAccounts";
import {
  ACCOUNTS_PER_NETWORK_DAY, CODE_ATTEMPTS, CODE_MINUTES, CODE_WAIT_SECONDS, CODES_PER_EMAIL_DAY, CODES_PER_EMAIL_HOUR, CODES_PER_HOUR,
  CODES_PER_NETWORK_HOUR, emailStem, FIRST_CARD_DAYS, FIRST_CARD_ROWS_PER_NETWORK_DAY, FIRST_CARDS_PER_NETWORK_DAY, PENDING_SESSION_DAYS, REJECTED_DAYS, SIGNAL_DAYS,
  riskOf, SIGNUP_MINUTES, type SignalKind, type SignalMatches,
} from "./webAccountRules";

export type WebAccount = typeof webAccounts.$inferSelect;
export type WebAccountStatus = WebAccount['status'];
// keyed hashes, never what they were made from
export type Signals = { device: string; browser: string; network: string };

const ago = (amount: number, unit: 'days' | 'hours' | 'mins' | 'secs') => sql`now() - make_interval(${sql.raw(unit)} => ${amount})`;
const ahead = (amount: number, unit: 'days' | 'mins') => sql`now() + make_interval(${sql.raw(unit)} => ${amount})`;

// rules that count rows have no row to lock, so the ones about the same thing take turns here until the transaction ends.
// always in the order written in each method, or two of them could wait for each other
const takeTurns = (client: DrizzleClient, what: 'everyone' | 'email' | 'network', value = '') =>
  client.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${`web-accounts:${what}:${value}`}, 0))`);

// a card this person already drew and didn't use, even after clearing the cookies. without the token or the device's own id it
// takes the same browser on the same network, or everyone behind one IP would get the same card
async function findDrawn(client: DrizzleClient, s: Signals, tokenHash = ''): Promise<{ tokenHash: string; cardId: number; by: 'token' | 'device' | 'looks' } | undefined> {
  const by = sql<'token' | 'device' | 'looks'>`CASE WHEN ${webFirstCards.tokenHash} = ${tokenHash} THEN 'token' WHEN ${webFirstCards.deviceHash} = ${s.device} THEN 'device' ELSE 'looks' END`;
  const [row] = await client
    .select({ tokenHash: webFirstCards.tokenHash, cardId: webFirstCards.cardId, by })
    .from(webFirstCards)
    .where(and(isNull(webFirstCards.usedAt), gt(webFirstCards.expiresAt, sql`now()`),
      sql`(${webFirstCards.tokenHash} = ${tokenHash} OR ${webFirstCards.deviceHash} = ${s.device} OR (${webFirstCards.browserHash} = ${s.browser} AND ${webFirstCards.networkHash} = ${s.network}))`))
    .orderBy(desc(eq(webFirstCards.tokenHash, tokenHash)), desc(eq(webFirstCards.deviceHash, s.device)), webFirstCards.createdAt)
    .limit(1)
    .for('update');
  return row;
}

const countOf = async (client: DrizzleClient, query: SQL): Promise<number> =>
  Number((await client.execute<{ count: string }>(query)).rows[0]!.count);

export type FirstCard = { state: 'held' | 'drawn'; cardId: number } | { state: 'limit' | 'none' };
export type CodeRequest = 'ok' | 'wait' | 'limit';
export type CodeCheck = { state: 'ok'; email: string } | { state: 'wrong'; left: number } | { state: 'gone' };
export type SignUp = { state: 'created'; accountId: string } | { state: 'unverified' | 'exists' | 'limit' | 'taken' };
export type Decision = { ok: true; userId?: number } | { ok: false; reason: 'not_found' | 'decided' };

// how many other accounts share one kind of signal with `web_accounts.id`
const sharing = (kind: SignalKind) => sql<number>`(
  SELECT count(DISTINCT o."accountId")::int FROM web_account_signals s
  JOIN web_account_signals o ON o.kind = s.kind AND o.hash = s.hash AND o."accountId" <> s."accountId"
  WHERE s."accountId" = web_accounts.id AND s.kind = ${kind})`;
const sameStem = sql<number>`(
  SELECT count(*)::int FROM web_accounts o
  WHERE o."emailStem" = web_accounts."emailStem" AND o.id <> web_accounts.id AND length(split_part(web_accounts."emailStem", '@', 1)) >= 3)`;
// what was drawn on the same network around the same time and left there, which is what trying until a good one comes looks like
const leftBehind = sql<number>`(
  SELECT count(*)::int FROM web_first_cards f
  WHERE f."usedAt" IS NULL AND NOT f."isCopy" AND f."createdAt" BETWEEN web_accounts."createdAt" - interval '1 day' AND web_accounts."createdAt"
    AND f."networkHash" IN (SELECT hash FROM web_account_signals WHERE "accountId" = web_accounts.id AND kind = 'network'))`;

export class WebAccountsDB {
  // draws it once. asking again, reloading or clearing the cookies brings the same one back.
  // 'held': `heldHash` is still good. 'drawn': from now on the browser has to keep the token of `newHash`
  static firstCard = maybeTransaction('webFirstCard', async (client, newHash: string, signals: Signals, heldHash?: string): Promise<FirstCard> => {
    await takeTurns(client, 'network', signals.network);
    const found = await findDrawn(client, signals, heldHash);
    if (found?.by === 'token') return { state: 'held', cardId: found.cardId };
    if (found?.by === 'device') {
      // only the token was lost, and the new one takes over the same draw
      await client.update(webFirstCards).set({ tokenHash: newHash }).where(eq(webFirstCards.tokenHash, found.tokenHash));
      return { state: 'drawn', cardId: found.cardId };
    }

    const { rows: [today] } = await client.execute<{ rows: number; draws: number }>(sql`
      SELECT count(*)::int AS rows, count(*) FILTER (WHERE NOT "isCopy")::int AS draws
      FROM web_first_cards WHERE "networkHash" = ${signals.network} AND "createdAt" > ${ago(1, 'days')}`);
    if (today!.rows >= FIRST_CARD_ROWS_PER_NETWORK_DAY || (!found && today!.draws >= FIRST_CARDS_PER_NETWORK_DAY)) return { state: 'limit' };
    const cardId = found?.cardId ?? await GachaLogic.rollAnyCard(client);
    if (cardId === undefined) return { state: 'none' };
    // a copy and not the other one's row: two people at home with the same phone would take it from each other
    await client.insert(webFirstCards).values({
      tokenHash: newHash, cardId, deviceHash: signals.device, browserHash: signals.browser, networkHash: signals.network, isCopy: !!found, expiresAt: ahead(FIRST_CARD_DAYS, 'days'),
    });
    return { state: 'drawn', cardId };
  })

  // counted before anything is sent, whoever the email belongs to and even if the mail service then refuses it
  static requestCode = maybeTransaction('requestWebCode', async (client, tokenHash: string, email: string, codeHash: string, networkHash: string): Promise<CodeRequest> => {
    await takeTurns(client, 'everyone');
    const { rows: [sent] } = await client.execute<Record<'recent' | 'hour' | 'day' | 'network' | 'everyone', number>>(sql`
      SELECT count(*) FILTER (WHERE email = ${email} AND "createdAt" > ${ago(CODE_WAIT_SECONDS, 'secs')})::int AS recent,
             count(*) FILTER (WHERE email = ${email} AND "createdAt" > ${ago(1, 'hours')})::int AS hour,
             count(*) FILTER (WHERE email = ${email})::int AS day,
             count(*) FILTER (WHERE "networkHash" = ${networkHash} AND "createdAt" > ${ago(1, 'hours')})::int AS network,
             count(*) FILTER (WHERE "createdAt" > ${ago(1, 'hours')})::int AS everyone
      FROM web_login_codes WHERE "createdAt" > ${ago(1, 'days')}`);
    if (sent!.recent > 0) return 'wait';
    if (sent!.hour >= CODES_PER_EMAIL_HOUR || sent!.day >= CODES_PER_EMAIL_DAY || sent!.network >= CODES_PER_NETWORK_HOUR || sent!.everyone >= CODES_PER_HOUR) return 'limit';
    await client.insert(webLoginCodes).values({ tokenHash, email, codeHash, networkHash, expiresAt: ahead(CODE_MINUTES, 'mins') });
    return 'ok';
  })

  // the guess is counted in the same statement that lets it be made, so many at once can't get past the limit
  static checkCode = maybeTransaction('checkWebCode', async (client, tokenHash: string, codeHash: string): Promise<CodeCheck> => {
    const [code] = await client.update(webLoginCodes)
      .set({ attempts: sql`${webLoginCodes.attempts} + 1` })
      .where(and(eq(webLoginCodes.tokenHash, tokenHash), isNull(webLoginCodes.verifiedAt), gt(webLoginCodes.expiresAt, sql`now()`), sql`${webLoginCodes.attempts} < ${CODE_ATTEMPTS}`))
      .returning();
    if (!code) return { state: 'gone' };
    if (code.codeHash !== codeHash) return { state: 'wrong', left: CODE_ATTEMPTS - code.attempts };
    await client.update(webLoginCodes).set({ verifiedAt: sql`now()` }).where(eq(webLoginCodes.tokenHash, tokenHash));
    return { state: 'ok', email: code.email };
  })

  // spends a checked code to sign in to the account that has that email. null: nobody does, and the code can still create one
  static signIn = maybeTransaction('signInWebAccount', async (client, tokenHash: string): Promise<Pick<WebAccount, 'id' | 'status'> | null> => {
    const email = await WebAccountsDB.provenEmail(client, tokenHash);
    if (!email) return null;
    const [account] = await client.select({ id: webAccounts.id, status: webAccounts.status }).from(webAccounts).where(eq(webAccounts.email, email));
    if (!account) return null;
    await client.update(webLoginCodes).set({ usedAt: sql`now()` }).where(eq(webLoginCodes.tokenHash, tokenHash));
    return account;
  })

  private static async provenEmail(client: DrizzleClient, tokenHash: string): Promise<string | undefined> {
    const [code] = await client.select({ email: webLoginCodes.email }).from(webLoginCodes)
      .where(and(eq(webLoginCodes.tokenHash, tokenHash), isNull(webLoginCodes.usedAt), gt(webLoginCodes.verifiedAt, ago(SIGNUP_MINUTES, 'mins'))))
      .for('update');
    return code?.email;
  }

  // whoever is choosing an @ has just checked their email. nobody else gets to ask which ones are taken
  static canSignUp = maybeTransaction('canSignUp', async (client, tokenHash: string) => !!(await WebAccountsDB.provenEmail(client, tokenHash)))

  // no player yet, only the request for one. the email comes from the code and never from the form
  static create = maybeTransaction('createWebAccount', async (
    client, tokenHash: string, data: { displayName: string; handle: string; language: string; device: string }, signals: Signals, cardHash?: string,
  ): Promise<SignUp> => {
    const email = await WebAccountsDB.provenEmail(client, tokenHash);
    if (!email) return { state: 'unverified' };
    await takeTurns(client, 'network', signals.network);
    const today = await countOf(client, sql`
      SELECT count(*) FROM web_accounts a JOIN web_account_signals s ON s."accountId" = a.id
      WHERE s.kind = 'network' AND s.hash = ${signals.network} AND a."createdAt" > ${ago(1, 'days')}`);
    if (today >= ACCOUNTS_PER_NETWORK_DAY) return { state: 'limit' };
    // before the code is spent, so they can pick another one
    await UsersDB.lockHandle(client, data.handle);
    if ((await UsersDB.takenHandlesWithClient(client, [data.handle])).size) return { state: 'taken' };

    const [account] = await client.insert(webAccounts).values({ ...data, email, emailStem: emailStem(email) }).onConflictDoNothing().returning({ id: webAccounts.id });
    await client.update(webLoginCodes).set({ usedAt: sql`now()` }).where(eq(webLoginCodes.tokenHash, tokenHash));
    if (!account) return { state: 'exists' };

    const drawn = await findDrawn(client, signals, cardHash);
    if (drawn) await client.update(webFirstCards).set({ usedBy: account.id, usedAt: sql`now()` }).where(eq(webFirstCards.tokenHash, drawn.tokenHash));
    const cardId = drawn?.cardId ?? await GachaLogic.rollAnyCard(client);
    if (cardId !== undefined) await client.update(webAccounts).set({ firstCardId: cardId }).where(eq(webAccounts.id, account.id));

    await client.insert(webAccountSignals).values((['device', 'browser', 'network'] as const).map(kind => ({ accountId: account.id, kind, hash: signals[kind] })));
    return { state: 'created', accountId: account.id };
  })

  static startPending = maybeTransaction('startPendingWebSession', async (client, tokenHash: string, accountId: string) => {
    await client.insert(webPendingSessions).values({ tokenHash, accountId, expiresAt: ahead(PENDING_SESSION_DAYS, 'days') });
  })

  static endPending = maybeTransaction('endPendingWebSession', async (client, tokenHash: string) => {
    await client.delete(webPendingSessions).where(eq(webPendingSessions.tokenHash, tokenHash));
  })

  static async findPending(tokenHash: string): Promise<WebAccount | undefined> {
    const [row] = await db.select({ account: webAccounts }).from(webPendingSessions)
      .innerJoin(webAccounts, eq(webAccounts.id, webPendingSessions.accountId))
      .where(and(eq(webPendingSessions.tokenHash, tokenHash), gt(webPendingSessions.expiresAt, sql`now()`)));
    return row?.account;
  }

  static async cardToShow(cardId: number) {
    const [card] = await db.select({ id: cards.id, name: cards.name, imageUrl: cards.imageUrl, rarity: rarities.name }).from(cards)
      .innerJoin(rarities, eq(rarities.id, cards.rarityId)).where(eq(cards.id, cardId));
    return card;
  }

  // the first card and who they are, only the first time they get in
  static welcome = maybeTransaction('welcomeWebAccount', async (client, id: string): Promise<{ cardId: number; name: string; handle: string | null; avatarUrl: string } | null> => {
    const [row] = await client.update(webAccounts).set({ welcomedAt: sql`now()` }).where(and(eq(webAccounts.id, id), eq(webAccounts.status, 'approved'), isNull(webAccounts.welcomedAt))).returning({ cardId: webAccounts.firstCardId });
    if (!row?.cardId) return null;
    const [user] = await client.select({ name: users.displayName, handle: users.handle, avatarUrl: users.avatarUrl }).from(linkedAccounts).innerJoin(users, eq(users.id, linkedAccounts.userId))
      .where(and(eq(linkedAccounts.platform, 'web'), eq(linkedAccounts.platformId, id)));
    return user ? { cardId: row.cardId, ...user } : null;
  })

  // ---- staff

  // the oldest first while they wait, and then the last decided
  static async list({ status, limit, offset }: { status: WebAccountStatus; limit: number; offset: number }) {
    const where = eq(webAccounts.status, status);
    const [rows, [count]] = await Promise.all([
      db.select({
        account: webAccounts, cardName: cards.name, rarityEmoji: rarities.emoji, leftBehind,
        device: sharing('device'), browser: sharing('browser'), network: sharing('network'), email: sameStem,
      }).from(webAccounts)
        .leftJoin(cards, eq(cards.id, webAccounts.firstCardId))
        .leftJoin(rarities, eq(rarities.id, cards.rarityId))
        .where(where)
        .orderBy(...(status === 'pending' ? [webAccounts.createdAt] : [desc(webAccounts.decidedAt)]), webAccounts.id)
        .limit(limit).offset(offset),
      db.select({ total: sql<number>`count(*)::int` }).from(webAccounts).where(where),
    ]);
    return {
      total: count!.total,
      rows: rows.map(({ device, browser, network, email, ...row }) => ({ ...row, matches: { device, browser, network, email } satisfies SignalMatches })),
    };
  }

  // which of these are waiting and share nothing with anyone
  static async clearOf(ids: string[]): Promise<string[]> {
    const rows = await db.select({ id: webAccounts.id, device: sharing('device'), browser: sharing('browser'), network: sharing('network'), email: sameStem })
      .from(webAccounts).where(and(inArray(webAccounts.id, ids), eq(webAccounts.status, 'pending')));
    return rows.filter(({ id, ...matches }) => riskOf(matches) === 'none').map(r => r.id);
  }

  // the other accounts behind those numbers, with what each one shares
  static async related(id: string) {
    const { rows } = await db.execute<{ id: string; displayName: string; email: string; status: WebAccountStatus; isBanned: boolean; shares: (SignalKind | 'email')[] }>(sql`
      SELECT a.id, a."displayName", a.email, a.status, coalesce(u."isBanned", false) AS "isBanned", array_agg(DISTINCT m.what ORDER BY m.what) AS shares
      FROM (
        SELECT o."accountId" AS id, o.kind::text AS what FROM web_account_signals s
        JOIN web_account_signals o ON o.kind = s.kind AND o.hash = s.hash AND o."accountId" <> s."accountId" WHERE s."accountId" = ${id}
        UNION
        SELECT o.id, 'email' FROM web_accounts me JOIN web_accounts o ON o."emailStem" = me."emailStem" AND o.id <> me.id
        WHERE me.id = ${id} AND length(split_part(me."emailStem", '@', 1)) >= 3
      ) m
      JOIN web_accounts a ON a.id = m.id
      LEFT JOIN ${linkedAccounts} l ON l.platform = 'web' AND l."platformId" = a.id::text
      LEFT JOIN ${users} u ON u.id = l."userId"
      GROUP BY a.id, u."isBanned"
      ORDER BY count(DISTINCT m.what) DESC, a."createdAt" DESC
      LIMIT 30`);
    return rows;
  }

  // the player is made here and nowhere else. the row is locked, so two of the staff at once make one.
  // a refused account can still be approved: mistakes get fixed by email
  static approve = maybeTransaction('approveWebAccount', async (client, id: string, by: string, incomeInflationRate: number): Promise<Decision> => {
    const [account] = await client.select().from(webAccounts).where(eq(webAccounts.id, id)).for('update');
    if (!account) return { ok: false, reason: 'not_found' };
    if (account.status === 'approved') return { ok: false, reason: 'decided' };

    // deleted or merged since it was drawn: they still get one
    const cardId = account.firstCardId ?? await GachaLogic.rollAnyCard(client);
    const [card] = cardId === undefined ? [] : await client.select({ imageUrl: cards.imageUrl }).from(cards).where(eq(cards.id, cardId));
    // some cards are videos, and a photo can't be one
    const avatarUrl = card?.imageUrl && !card.imageUrl.endsWith('.mp4') ? card.imageUrl : '';
    const user = await UsersDB.ensureUserWithClient(client, { platform: 'web', platformId: id, displayName: account.displayName, avatarUrl, language: account.language });
    if (!user) throw new Error(`could not create the player of web account ${id}`);
    if (card) await CardsDB.addUserCardWithClient(client, user.id, cardId!, incomeInflationRate);
    if (account.handle) await client.update(users).set({ handle: account.handle, handleChangedAt: sql`now()` }).where(eq(users.id, user.id));
    await client.update(webAccounts).set({ status: 'approved', handle: null, decidedAt: sql`now()`, decidedBy: by, decisionEmailedAt: null, firstCardId: cardId ?? null }).where(eq(webAccounts.id, id));
    return { ok: true, userId: user.id };
  })

  // only one that is waiting: a player that is already in gets banned instead
  static reject = maybeTransaction('rejectWebAccount', async (client, id: string, by: string): Promise<Decision> => {
    const [done] = await client.update(webAccounts).set({ status: 'rejected', handle: null, decidedAt: sql`now()`, decidedBy: by, decisionEmailedAt: null })
      .where(and(eq(webAccounts.id, id), eq(webAccounts.status, 'pending'))).returning({ id: webAccounts.id });
    if (done) return { ok: true };
    const [exists] = await client.select({ id: webAccounts.id }).from(webAccounts).where(eq(webAccounts.id, id));
    return { ok: false, reason: exists ? 'decided' : 'not_found' };
  })

  // when someone asks for their data to be deleted. a player is deleted first, the way everyone else's is, and what is left here after that
  static forget = maybeTransaction('forgetWebAccount', async (client, id: string): Promise<boolean> => {
    const gone = await client.delete(webAccounts).where(and(
      eq(webAccounts.id, id),
      sql`(${webAccounts.status} <> 'approved' OR NOT EXISTS (SELECT 1 FROM linked_accounts l WHERE l.platform = 'web' AND l."platformId" = ${webAccounts.id}::text))`,
    )).returning({ email: webAccounts.email });
    for (const { email } of gone) await client.delete(webLoginCodes).where(eq(webLoginCodes.email, email));
    return gone.length > 0;
  })

  // ---- the bot's schedules. ids only: inside a workflow DBOS saves what these take and answer, and an email shouldn't be in there

  // one that couldn't be sent for a whole day is given up on: they still find out by signing in
  static unsentDecisions = maybeTransaction('unsentWebDecisions', async (client, limit: number): Promise<string[]> => {
    const rows = await client.select({ id: webAccounts.id }).from(webAccounts)
      .where(and(gt(webAccounts.decidedAt, ago(1, 'days')), isNull(webAccounts.decisionEmailedAt))).orderBy(webAccounts.decidedAt).limit(limit);
    return rows.map(r => r.id);
  })

  static markEmailed = maybeTransaction('markWebAccountEmailed', async (client, id: string, told: WebAccountStatus) => {
    // staff may have changed their mind while it was being sent, and that one has to go too
    await client.update(webAccounts).set({ decisionEmailedAt: sql`now()` }).where(and(eq(webAccounts.id, id), eq(webAccounts.status, told)));
  })

  static async find(id: string): Promise<WebAccount | undefined> {
    return (await db.select().from(webAccounts).where(eq(webAccounts.id, id)))[0];
  }

  // what the privacy policy promises to delete
  static purge = maybeTransaction('purgeWebAccounts', async (client) => {
    await client.delete(webLoginCodes).where(sql`${webLoginCodes.createdAt} < ${ago(1, 'days')}`);
    await client.delete(webPendingSessions).where(sql`${webPendingSessions.expiresAt} <= now()`);
    await client.delete(webFirstCards).where(sql`CASE WHEN ${webFirstCards.usedAt} IS NULL THEN ${webFirstCards.expiresAt} <= now() ELSE ${webFirstCards.usedAt} < ${ago(SIGNAL_DAYS, 'days')} END`);
    await client.delete(webAccounts).where(and(eq(webAccounts.status, 'rejected'), sql`${webAccounts.decidedAt} < ${ago(REJECTED_DAYS, 'days')}`));
    await client.delete(webAccountSignals).where(sql`${webAccountSignals.seenAt} < ${ago(SIGNAL_DAYS, 'days')}
      AND ${webAccountSignals.accountId} IN (SELECT id FROM web_accounts WHERE status <> 'pending')`);
  })
}
