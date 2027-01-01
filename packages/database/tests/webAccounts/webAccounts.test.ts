import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { createHash, randomBytes } from "node:crypto";
import { and, eq, inArray, like, or, sql } from "drizzle-orm";
import { TestFixtures, caught, deleteCascade } from "@girae/tests";
import { db } from "../../index";
import { CardsDB } from "../../cards";
import { PlayerSessionsDB } from "../../playerSessions";
import { cards, categories, userCards } from "../../schemas/cards";
import { linkedAccounts, users } from "../../schemas/users";
import { webAccounts, webAccountSignals, webFirstCards, webLoginCodes, webPendingSessions } from "../../schemas/webAccounts";
import { UsersDB } from "../../users";
import { WebAccountsDB, type Signals } from "../../webAccounts";
import {
  ACCOUNTS_PER_NETWORK_DAY, CODE_ATTEMPTS, CODES_PER_EMAIL_DAY, CODES_PER_EMAIL_HOUR, CODES_PER_NETWORK_HOUR, FIRST_CARDS_PER_NETWORK_DAY, REJECTED_DAYS, SIGNAL_DAYS,
} from "../../webAccountRules";

const hash = (value: string) => createHash("sha256").update(value).digest("hex");
const fresh = () => hash(randomBytes(16).toString("hex"));
const someone = (over: Partial<Signals> = {}): Signals => ({ device: fresh(), browser: fresh(), network: fresh(), ...over });
// letters only: the numbers of an address are left out when they are compared
const letters = (n: number) => [...randomBytes(n)].map(b => String.fromCharCode(97 + (b % 26))).join("");
const RUN = letters(10);
const newEmail = () => `${letters(14)}@${RUN}.test.com`;
const back = (time: string) => sql`now() - ${time}::interval`;

describe("WebAccountsDB", () => {
  const base = new TestFixtures();
  let fx: TestFixtures;
  let cardId: number;
  const networks = new Set<string>();
  const on = (s: Signals) => { networks.add(s.network); return s; };

  // without the game's own cards, the only thing a draw can give is ours
  beforeAll(async () => {
    const categoryId = (await base.category({ name: `Test Web ${RUN}` })).id;
    const subcategoryId = (await base.subcategory({ categoryId, name: `Test Web Sub ${RUN}` })).id;
    for (let i = 0; i < 12; i++) {
      cardId = (await base.card({ name: `Test Web Card ${RUN} ${i}`, subcategoryId })).id;
      await db.update(cards).set({ imageUrl: `https://cdn.girae.io/test-${i}.jpg` }).where(eq(cards.id, cardId));
    }
  });
  beforeEach(() => { fx = new TestFixtures() });
  afterEach(async () => {
    const accounts = await db.select({ id: webAccounts.id }).from(webAccounts).where(like(webAccounts.email, `%@${RUN}.test.com`));
    for (const { id } of accounts) {
      const player = await UsersDB.findAccount("web", id);
      if (player) {
        await deleteCascade("users", sql`id = ${player.id}`);
      }
    }
    if (networks.size) await db.delete(webFirstCards).where(inArray(webFirstCards.networkHash, [...networks]));
    await db.delete(webAccounts).where(like(webAccounts.email, `%@${RUN}.test.com`));
    await db.delete(webLoginCodes).where(or(like(webLoginCodes.email, `%@${RUN}.test.com`), networks.size ? inArray(webLoginCodes.networkHash, [...networks]) : undefined));
    networks.clear();
    await fx.cleanup();
  });
  afterAll(() => base.cleanup());

  // a code that was checked, the way the site gets to one
  async function proven(email = newEmail(), s = on(someone())) {
    const [token, code] = [fresh(), fresh()];
    expect(await WebAccountsDB.requestCode(token, email, code, s.network)).toBe("ok");
    expect(await WebAccountsDB.checkCode(token, code)).toEqual({ state: "ok", email });
    return { token, email, s };
  }
  const newHandle = () => `t${randomBytes(6).toString("hex")}`;
  async function signedUp(email?: string, s?: Signals, cardHash?: string) {
    const p = await proven(email, s);
    const made = await WebAccountsDB.create(p.token, { displayName: "Test Web", handle: newHandle(), language: "pt", device: "Chrome, Windows" }, p.s, cardHash);
    if (made.state !== "created") throw new Error(made.state);
    return { ...p, id: made.accountId, account: (await WebAccountsDB.find(made.accountId))! };
  }
  const draw = (s: Signals, held?: string) => { const token = fresh(); return WebAccountsDB.firstCard(token, on(s), held).then(r => ({ ...r, token }) as { state: string; cardId: number; token: string }); };
  const rowsOn = (s: Signals) => db.select().from(webFirstCards).where(eq(webFirstCards.networkHash, s.network));

  describe("the first card", () => {
    test("reloading brings the same one", async () => {
      const me = someone();
      const first = await draw(me);
      expect(first.state).toBe("drawn");
      for (let i = 0; i < 5; i++) expect(await draw(me, first.token)).toMatchObject({ state: "held", cardId: first.cardId });
      expect(await rowsOn(me)).toHaveLength(1);
    });

    test("so does clearing the cookies, or a private window", async () => {
      const me = someone();
      const { cardId } = await draw(me);
      for (let i = 0; i < 5; i++) expect((await draw({ ...me, device: fresh() })).cardId).toBe(cardId);
    });

    test("losing only the token keeps one row, and the new token works", async () => {
      const me = someone();
      const first = await draw(me);
      const second = await draw(me);
      expect(second).toMatchObject({ state: "drawn", cardId: first.cardId });
      expect(await rowsOn(me)).toHaveLength(1);
      expect((await draw(me, second.token)).state).toBe("held");
    });

    test("a token from somewhere else is worth nothing", async () => {
      const mine = await draw(someone());
      const made = await draw(someone(), hash("made up"));
      expect(made.state).toBe("drawn");
      expect(made.token).not.toBe(mine.token);
    });

    test("twenty at once from the same browser are one draw", async () => {
      const me = someone();
      const got = await Promise.all(Array.from({ length: 20 }, () => draw({ ...me, device: fresh() })));
      expect(new Set(got.map(g => g.cardId)).size).toBe(1);
      expect((await rowsOn(me)).filter(r => !r.isCopy)).toHaveLength(1);
    });

    test("two people at home with the same phone don't take each other's", async () => {
      const one = someone();
      const two = { ...one, device: fresh() };
      const [a, b] = [await draw(one), await draw(two)];
      expect(await draw(one, a.token)).toMatchObject({ state: "held" });
      expect(await draw(two, b.token)).toMatchObject({ state: "held" });
      const [first, second] = [await signedUp(undefined, one, a.token), await signedUp(undefined, two, b.token)];
      expect(first.account.firstCardId).toBe(a.cardId);
      expect(second.account.firstCardId).toBe(b.cardId);
    });

    test("different browsers behind one IP draw their own, up to the day's limit", async () => {
      const network = fresh();
      for (let i = 0; i < FIRST_CARDS_PER_NETWORK_DAY; i++) expect((await draw(someone({ network }))).state).toBe("drawn");
      expect((await draw(someone({ network }))).state).toBe("limit");
      await db.update(webFirstCards).set({ createdAt: back("25 hours") }).where(eq(webFirstCards.networkHash, network));
      expect((await draw(someone({ network }))).state).toBe("drawn");
    });

    test("the limit holds when they all come together", async () => {
      const network = fresh();
      const got = await Promise.all(Array.from({ length: FIRST_CARDS_PER_NETWORK_DAY + 15 }, () => draw(someone({ network }))));
      expect(got.filter(g => g.state === "drawn")).toHaveLength(FIRST_CARDS_PER_NETWORK_DAY);
    });

    test("an expired one is gone", async () => {
      const me = someone();
      const first = await draw(me);
      await db.update(webFirstCards).set({ expiresAt: back("1 minute") }).where(eq(webFirstCards.tokenHash, first.token));
      expect((await draw(me, first.token)).state).toBe("drawn");
    });

    test("never gives a card of an event, a hidden category, or one with no picture", async () => {
      const soon = new Date(Date.now() - 3_600_000), later = new Date(Date.now() + 86_400_000);
      const event = await fx.category({ name: `Test Web Event ${RUN}` });
      await db.update(categories).set({ eventStartsAt: soon, eventEndsAt: later }).where(eq(categories.id, event.id));
      const hidden = await fx.category({ name: `Test Web Hidden ${RUN}` });
      await db.update(categories).set({ isHidden: true }).where(eq(categories.id, hidden.id));
      const plain = await fx.category({ name: `Test Web Blank ${RUN}` });
      const forbidden: number[] = [];
      for (const [i, c] of [event, hidden, plain].entries()) {
        const card = await fx.card({ name: `Test Web No ${RUN} ${i}`, subcategoryId: (await fx.subcategory({ categoryId: c.id, name: `Test Web No Sub ${RUN} ${i}` })).id });
        await db.update(cards).set({ imageUrl: i === 2 ? null : "https://cdn.girae.io/x.jpg" }).where(eq(cards.id, card.id));
        forbidden.push(card.id);
      }
      for (let i = 0; i < 30; i++) expect(forbidden).not.toContain((await draw(someone())).cardId);
    });
  });

  describe("the code", () => {
    test("works once, in the browser that asked", async () => {
      const { token, email } = await proven();
      expect(await WebAccountsDB.checkCode(token, fresh())).toEqual({ state: "gone" });
      const [other, code] = [fresh(), fresh()];
      await db.update(webLoginCodes).set({ createdAt: back("2 minutes") }).where(eq(webLoginCodes.email, email));
      await WebAccountsDB.requestCode(other, email, code, on(someone()).network);
      expect(await WebAccountsDB.checkCode(fresh(), code)).toEqual({ state: "gone" });
      expect((await WebAccountsDB.checkCode(other, code)).state).toBe("ok");
    });

    test("counts wrong guesses and stops, even for the right one after", async () => {
      const [token, code] = [fresh(), fresh()];
      await WebAccountsDB.requestCode(token, newEmail(), code, on(someone()).network);
      for (let left = CODE_ATTEMPTS - 1; left >= 0; left--) expect(await WebAccountsDB.checkCode(token, fresh())).toEqual({ state: "wrong", left });
      expect(await WebAccountsDB.checkCode(token, code)).toEqual({ state: "gone" });
    });

    test("fifty guesses at once are still only a few", async () => {
      const [token, code] = [fresh(), fresh()];
      await WebAccountsDB.requestCode(token, newEmail(), code, on(someone()).network);
      const got = await Promise.all(Array.from({ length: 50 }, () => WebAccountsDB.checkCode(token, fresh())));
      expect(got.filter(g => g.state === "wrong")).toHaveLength(CODE_ATTEMPTS);
    });

    test("an old one doesn't work", async () => {
      const [token, code] = [fresh(), fresh()];
      await WebAccountsDB.requestCode(token, newEmail(), code, on(someone()).network);
      await db.update(webLoginCodes).set({ expiresAt: back("1 second") }).where(eq(webLoginCodes.tokenHash, token));
      expect(await WebAccountsDB.checkCode(token, code)).toEqual({ state: "gone" });
    });

    test("one a minute for an email, whoever asks", async () => {
      const email = newEmail();
      const got = await Promise.all(Array.from({ length: 10 }, () => WebAccountsDB.requestCode(fresh(), email, fresh(), on(someone()).network)));
      expect(got.filter(g => g === "ok")).toHaveLength(1);
      expect(new Set(got)).toEqual(new Set(["ok", "wait"]));
    });

    const older = (email: string, time: string) => db.update(webLoginCodes).set({ createdAt: sql`${webLoginCodes.createdAt} - ${time}::interval` }).where(eq(webLoginCodes.email, email));
    test("a few an hour, and a few more a day", async () => {
      const email = newEmail();
      const ask = () => WebAccountsDB.requestCode(fresh(), email, fresh(), on(someone()).network);
      for (let i = 0; i < CODES_PER_EMAIL_HOUR; i++) { expect(await ask()).toBe("ok"); await older(email, "2 minutes"); }
      expect(await ask()).toBe("limit");
      await older(email, "2 hours");
      for (let i = CODES_PER_EMAIL_HOUR; i < CODES_PER_EMAIL_DAY; i++) { expect(await ask()).toBe("ok"); await older(email, "2 minutes"); }
      await older(email, "2 hours");
      expect(await ask()).toBe("limit");
    });

    test("one network can't send to everyone", async () => {
      const { network } = on(someone());
      for (let i = 0; i < CODES_PER_NETWORK_HOUR; i++) expect(await WebAccountsDB.requestCode(fresh(), newEmail(), fresh(), network)).toBe("ok");
      expect(await WebAccountsDB.requestCode(fresh(), newEmail(), fresh(), network)).toBe("limit");
      expect(await WebAccountsDB.requestCode(fresh(), newEmail(), fresh(), on(someone()).network)).toBe("ok");
    });

    test("the database refuses a code or token that isn't hashed", async () => {
      expect(await caught(WebAccountsDB.requestCode(fresh(), newEmail(), "123456", fresh()))).toBeDefined();
      expect(await caught(WebAccountsDB.requestCode("token", newEmail(), fresh(), fresh()))).toBeDefined();
    });
  });

  describe("signing up", () => {
    test("makes a request and no player", async () => {
      const before = await db.$count(users);
      const { id, account, email } = await signedUp();
      expect(account).toMatchObject({ email, status: "pending", displayName: "Test Web", decidedAt: null });
      expect(account.firstCardId).not.toBeNull();
      expect(await UsersDB.findAccount("web", id)).toBeUndefined();
      expect(await PlayerSessionsDB.create("web", id)).toBeNull();
      expect(await db.$count(users)).toBe(before);
    });

    test("needs a code that was checked, and spends it", async () => {
      const data = { displayName: "Test Web", handle: newHandle(), language: "pt", device: "x" }, s = on(someone());
      const [token, code] = [fresh(), fresh()];
      expect((await WebAccountsDB.create(token, data, s)).state).toBe("unverified");
      await WebAccountsDB.requestCode(token, newEmail(), code, s.network);
      expect((await WebAccountsDB.create(token, data, s)).state).toBe("unverified");
      await WebAccountsDB.checkCode(token, code);
      expect((await WebAccountsDB.create(token, data, s)).state).toBe("created");
      expect((await WebAccountsDB.create(token, data, s)).state).toBe("unverified");
    });

    test("a checked code doesn't last forever", async () => {
      const { token, s } = await proven();
      await db.update(webLoginCodes).set({ verifiedAt: back("31 minutes") }).where(eq(webLoginCodes.tokenHash, token));
      expect((await WebAccountsDB.create(token, { displayName: "a", handle: newHandle(), language: "pt", device: "x" }, s)).state).toBe("unverified");
      expect(await WebAccountsDB.signIn(token)).toBeNull();
    });

    test("the @ is kept while they wait, moves to the player, and is free again after a refusal", async () => {
      const [one, two] = [await signedUp(), await signedUp()];
      const [handle, other] = [one.account.handle!, two.account.handle!];
      const player = (await fx.user({ displayName: "Test Web Handle" })).id;
      expect(await UsersDB.setHandle(player, handle)).toEqual({ ok: false, reason: "taken" });
      const suggested = (await UsersDB.suggestHandles(handle))!;
      expect(suggested).toHaveLength(3);
      for (const s of suggested) expect(await UsersDB.suggestHandles(s)).toBeUndefined();

      const late = await proven();
      expect(await WebAccountsDB.create(late.token, { displayName: "a", handle, language: "pt", device: "x" }, late.s)).toEqual({ state: "taken" });
      expect((await WebAccountsDB.create(late.token, { displayName: "a", handle: newHandle(), language: "pt", device: "x" }, late.s)).state).toBe("created");

      const done = await WebAccountsDB.approve(one.id, "staff", 1);
      expect((await UsersDB.getUserById((done as { userId: number }).userId))!.handle).toBe(handle);
      expect((await WebAccountsDB.find(one.id))!.handle).toBeNull();
      expect(await UsersDB.setHandle(player, handle)).toEqual({ ok: false, reason: "taken" });
      const { firstCardId, displayName } = (await WebAccountsDB.find(one.id))!;
      expect([await WebAccountsDB.welcome(one.id), await WebAccountsDB.welcome(one.id)]).toMatchObject([{ cardId: firstCardId, name: displayName }, null]);

      await WebAccountsDB.reject(two.id, "staff");
      expect(await UsersDB.setHandle(player, other)).toEqual({ ok: true });
    });

    test("a player and someone signing up can't both get the same @", async () => {
      for (let i = 0; i < 5; i++) {
        const [p, handle, player] = [await proven(), newHandle(), (await fx.user({ displayName: "Test Web Race" })).id];
        const [made, set] = await Promise.all([WebAccountsDB.create(p.token, { displayName: "a", handle, language: "pt", device: "x" }, p.s), UsersDB.setHandle(player, handle)]);
        expect([made.state === "created", set.ok].filter(Boolean)).toHaveLength(1);
      }
    });

    test("ten clicks at once make one account", async () => {
      const { token, s, email } = await proven();
      const got = await Promise.all(Array.from({ length: 10 }, () => WebAccountsDB.create(token, { displayName: "a", handle: newHandle(), language: "pt", device: "x" }, s)));
      expect(got.filter(g => g.state === "created")).toHaveLength(1);
      expect(await db.$count(webAccounts, eq(webAccounts.email, email))).toBe(1);
    });

    test("two checked codes of one email make one account", async () => {
      const one = await proven();
      await db.update(webLoginCodes).set({ createdAt: back("2 minutes") }).where(eq(webLoginCodes.email, one.email));
      const two = await proven(one.email);
      const got = await Promise.all([one, two].map(p => WebAccountsDB.create(p.token, { displayName: "a", handle: newHandle(), language: "pt", device: "x" }, p.s)));
      expect(got.map(g => g.state).sort()).toEqual(["created", "exists"]);
    });

    test("gets the card that was drawn, once", async () => {
      const me = someone();
      const drawn = await draw(me);
      const { account, id } = await signedUp(undefined, me, drawn.token);
      expect(account.firstCardId).toBe(drawn.cardId);
      expect((await rowsOn(me))[0]).toMatchObject({ usedBy: id });
      // the second account of that browser draws another one
      expect((await draw(me, drawn.token)).state).toBe("drawn");
    });

    test("someone else's token doesn't give their card away twice", async () => {
      const mine = await draw(someone());
      const thief = await signedUp(undefined, on(someone()), mine.token);
      expect(thief.account.firstCardId).toBe(mine.cardId);
      const [row] = await db.select().from(webFirstCards).where(eq(webFirstCards.tokenHash, mine.token));
      expect(row!.usedBy).toBe(thief.id);
    });

    test("one network can't fill the queue", async () => {
      const { network } = on(someone());
      for (let i = 0; i < ACCOUNTS_PER_NETWORK_DAY; i++) await signedUp(undefined, someone({ network }));
      const p = await proven(undefined, someone({ network }));
      expect((await WebAccountsDB.create(p.token, { displayName: "a", handle: newHandle(), language: "pt", device: "x" }, p.s)).state).toBe("limit");
      // and it wasn't spent, so tomorrow's link in the same page still works
      expect(await db.$count(webLoginCodes, and(eq(webLoginCodes.tokenHash, p.token), sql`${webLoginCodes.usedAt} IS NULL`))).toBe(1);
    });

    test("a checked code signs in to the account, and can't be used again", async () => {
      const { email, id } = await signedUp();
      await db.update(webLoginCodes).set({ createdAt: back("2 minutes") }).where(eq(webLoginCodes.email, email));
      const { token } = await proven(email);
      expect(await WebAccountsDB.signIn(token)).toEqual({ id, status: "pending" });
      expect(await WebAccountsDB.signIn(token)).toBeNull();
    });
  });

  describe("staff", () => {
    test("approving makes the player, with the card", async () => {
      const { id, account } = await signedUp();
      const done = await WebAccountsDB.approve(id, "staff@girae.io", 1);
      expect(done.ok).toBe(true);
      const player = (await UsersDB.findAccount("web", id))!;
      expect(player).toMatchObject({ displayName: "Test Web", coins: player.coins, isBanned: false, usedDraws: 0 });
      // empty when the card is a video
      expect(player.avatarUrl).toMatch(/^$|^https:\/\/cdn\.girae\.io\/.+(?<!\.mp4)$/);
      expect(await db.select({ cardId: userCards.cardId, count: userCards.count }).from(userCards).where(eq(userCards.userId, player.id))).toEqual([{ cardId: account.firstCardId!, count: 1 }]);
      expect(await WebAccountsDB.find(id)).toMatchObject({ status: "approved", decidedBy: "staff@girae.io", decisionEmailedAt: null });
      expect(await UsersDB.getLocale("web", id)).toBe("pt");
      const token = (await PlayerSessionsDB.create("web", id))!;
      expect(await PlayerSessionsDB.resolve(token)).toMatchObject({ platform: "web", platformId: id, user: { id: player.id } });
    });

    test("eight of the staff at once make one player with one card", async () => {
      const { id } = await signedUp();
      const got = await Promise.all(Array.from({ length: 8 }, (_, i) => WebAccountsDB.approve(id, `staff${i}`, 1)));
      expect(got.filter(g => g.ok)).toHaveLength(1);
      const player = (await UsersDB.findAccount("web", id))!;
      expect(await db.select({ count: userCards.count }).from(userCards).where(eq(userCards.userId, player.id))).toEqual([{ count: 1 }]);
      expect(await db.$count(linkedAccounts, eq(linkedAccounts.platformId, id))).toBe(1);
    });

    test("approving and refusing at once ends one way", async () => {
      for (let i = 0; i < 6; i++) {
        const { id } = await signedUp();
        await Promise.all([WebAccountsDB.reject(id, "a"), WebAccountsDB.approve(id, "b", 1)]);
        // refusing first and then approving is allowed, the other way isn't
        expect((await WebAccountsDB.find(id))!.status).toBe("approved");
        expect(await UsersDB.findAccount("web", id)).toBeDefined();
      }
    });

    test("a refused one has no player, and can be approved later", async () => {
      const { id } = await signedUp();
      expect(await WebAccountsDB.reject(id, "staff")).toEqual({ ok: true });
      expect(await WebAccountsDB.reject(id, "staff")).toEqual({ ok: false, reason: "decided" });
      expect(await UsersDB.findAccount("web", id)).toBeUndefined();
      await WebAccountsDB.markEmailed(id, "rejected");
      expect((await WebAccountsDB.approve(id, "staff", 1)).ok).toBe(true);
      // it has to be told about this one too
      expect((await WebAccountsDB.find(id))!.decisionEmailedAt).toBeNull();
    });

    test("a player that is in can't be refused", async () => {
      const { id } = await signedUp();
      await WebAccountsDB.approve(id, "staff", 1);
      expect(await WebAccountsDB.reject(id, "staff")).toEqual({ ok: false, reason: "decided" });
    });

    test("an account that doesn't exist", async () => {
      const id = crypto.randomUUID();
      expect(await WebAccountsDB.approve(id, "staff", 1)).toEqual({ ok: false, reason: "not_found" });
      expect(await WebAccountsDB.reject(id, "staff")).toEqual({ ok: false, reason: "not_found" });
    });

    test("a card deleted or merged while they waited", async () => {
      const [gone, merged] = [await signedUp(), await signedUp()];
      const sub = (await fx.subcategory({ categoryId: (await fx.category({ name: `Test Web Del ${RUN}` })).id, name: `Test Web Del Sub ${RUN}` })).id;
      const [a, b, c] = [await fx.card({ name: `Test Web Del ${RUN} a`, subcategoryId: sub }), await fx.card({ name: `Test Web Del ${RUN} b`, subcategoryId: sub }), await fx.card({ name: `Test Web Del ${RUN} c`, subcategoryId: sub })];
      await db.update(webAccounts).set({ firstCardId: a.id }).where(eq(webAccounts.id, gone.id));
      await db.update(webAccounts).set({ firstCardId: b.id }).where(eq(webAccounts.id, merged.id));
      await CardsDB.deleteCard(a.id);
      await CardsDB.mergeCards(b.id, c.id);
      expect((await WebAccountsDB.find(merged.id))!.firstCardId).toBe(c.id);
      for (const { id } of [gone, merged]) expect((await WebAccountsDB.approve(id, "staff", 1)).ok).toBe(true);
      expect(await db.$count(userCards, eq(userCards.userId, (await UsersDB.findAccount("web", gone.id))!.id))).toBe(1);
    });

    test("counts what accounts share, and shows which", async () => {
      const [network, browser, device] = [fresh(), fresh(), fresh()];
      const stem = letters(10);
      const me = await signedUp(`${stem}01@${RUN}.test.com`, on(someone({ network, browser, device })));
      const sameDevice = await signedUp(undefined, on(someone({ device })));
      const sameHome = await signedUp(undefined, someone({ network, browser }));
      const neighbour = await signedUp(undefined, someone({ network }));
      const sameMail = await signedUp(`${stem}02@${RUN}.test.com`, on(someone()));
      await signedUp();

      const { rows } = await WebAccountsDB.list({ status: "pending", limit: 200, offset: 0 });
      expect(rows.find(r => r.account.id === me.id)!.matches).toEqual({ device: 1, browser: 1, network: 2, email: 1 });
      const related = await WebAccountsDB.related(me.id);
      expect(Object.fromEntries(related.map(r => [r.id, r.shares]))).toEqual({
        [sameDevice.id]: ["device"], [sameHome.id]: ["browser", "network"], [neighbour.id]: ["network"], [sameMail.id]: ["email"],
      });
      expect(related.every(r => !r.isBanned)).toBe(true);
    });

    test("says when a related player is banned", async () => {
      const device = fresh();
      const [bad, again] = [await signedUp(undefined, on(someone({ device }))), await signedUp(undefined, on(someone({ device })))];
      await WebAccountsDB.approve(bad.id, "staff", 1);
      await UsersDB.setBanned((await UsersDB.findAccount("web", bad.id))!.id, true);
      expect(await WebAccountsDB.related(again.id)).toMatchObject([{ id: bad.id, status: "approved", isBanned: true }]);
    });

    test("shows draws left behind on the same network", async () => {
      const { network } = on(someone());
      for (let i = 0; i < 4; i++) await draw(someone({ network }));
      const me = someone({ network });
      const drawn = await draw(me);
      const { id } = await signedUp(undefined, me, drawn.token);
      const { rows } = await WebAccountsDB.list({ status: "pending", limit: 200, offset: 0 });
      expect(rows.find(r => r.account.id === id)!.leftBehind).toBe(4);
    });

    test("waits its turn, without repeating or skipping between pages", async () => {
      const ids: string[] = [];
      for (let i = 0; i < 5; i++) ids.push((await signedUp()).id);
      await db.update(webAccounts).set({ createdAt: sql`'2020-01-01'::timestamptz` }).where(inArray(webAccounts.id, ids));
      const pages = [await WebAccountsDB.list({ status: "pending", limit: 2, offset: 0 }), await WebAccountsDB.list({ status: "pending", limit: 2, offset: 2 }), await WebAccountsDB.list({ status: "pending", limit: 1, offset: 4 })];
      expect(pages.flatMap(p => p.rows.map(r => r.account.id)).sort()).toEqual([...ids].sort());
    });
  });

  describe("what happens to it later", () => {
    test("decisions wait to be emailed, once each", async () => {
      const [yes, no, waiting] = [await signedUp(), await signedUp(), await signedUp()];
      await WebAccountsDB.approve(yes.id, "staff", 1);
      await WebAccountsDB.reject(no.id, "staff");
      const unsent = await WebAccountsDB.unsentDecisions(1000);
      expect(unsent).toContain(yes.id);
      expect(unsent).toContain(no.id);
      expect(unsent).not.toContain(waiting.id);
      // what was sent isn't what it is now
      await WebAccountsDB.markEmailed(yes.id, "rejected");
      expect(await WebAccountsDB.unsentDecisions(1000)).toContain(yes.id);
      await WebAccountsDB.markEmailed(yes.id, "approved");
      expect(await WebAccountsDB.unsentDecisions(1000)).not.toContain(yes.id);
      await db.update(webAccounts).set({ decidedAt: back("25 hours") }).where(eq(webAccounts.id, no.id));
      expect(await WebAccountsDB.unsentDecisions(1000)).not.toContain(no.id);
    });

    test("a pending login ends when it should", async () => {
      const { id } = await signedUp();
      const [one, two, old] = [fresh(), fresh(), fresh()];
      for (const t of [one, two, old]) await WebAccountsDB.startPending(t, id);
      await db.update(webPendingSessions).set({ expiresAt: back("1 second") }).where(eq(webPendingSessions.tokenHash, old));
      await WebAccountsDB.endPending(one);
      expect(await WebAccountsDB.findPending(one)).toBeUndefined();
      expect(await WebAccountsDB.findPending(old)).toBeUndefined();
      expect((await WebAccountsDB.findPending(two))!.id).toBe(id);
    });

    test("purge deletes what is too old and nothing else", async () => {
      const [waiting, refused, recent, player] = [await signedUp(), await signedUp(), await signedUp(), await signedUp()];
      await WebAccountsDB.reject(refused.id, "staff");
      await WebAccountsDB.reject(recent.id, "staff");
      await WebAccountsDB.approve(player.id, "staff", 1);
      await db.update(webAccounts).set({ decidedAt: back(`${REJECTED_DAYS + 1} days`) }).where(eq(webAccounts.id, refused.id));
      await db.update(webAccountSignals).set({ seenAt: back(`${SIGNAL_DAYS + 1} days`) }).where(inArray(webAccountSignals.accountId, [waiting.id, player.id]));
      const [kept, lost] = [someone(), someone()];
      await draw(kept);
      const gone = await draw(lost);
      await db.update(webFirstCards).set({ expiresAt: back("1 minute") }).where(eq(webFirstCards.tokenHash, gone.token));
      await db.update(webLoginCodes).set({ createdAt: back("25 hours") }).where(eq(webLoginCodes.email, waiting.email));

      await WebAccountsDB.purge();
      const signalsOf = (id: string) => db.$count(webAccountSignals, eq(webAccountSignals.accountId, id));
      expect(await WebAccountsDB.find(refused.id)).toBeUndefined();
      expect(await signalsOf(refused.id)).toBe(0);
      expect(await WebAccountsDB.find(recent.id)).toBeDefined();
      // staff still has to look at it
      expect(await signalsOf(waiting.id)).toBe(3);
      expect(await signalsOf(player.id)).toBe(0);
      expect(await UsersDB.findAccount("web", player.id)).toBeDefined();
      expect(await rowsOn(kept)).toHaveLength(1);
      expect(await rowsOn(lost)).toHaveLength(0);
      expect(await db.$count(webLoginCodes, eq(webLoginCodes.email, waiting.email))).toBe(0);
      expect(await db.$count(webLoginCodes, eq(webLoginCodes.email, recent.email))).toBe(1);
    });

    test("forget deletes everything about one that isn't a player", async () => {
      const [waiting, player] = [await signedUp(), await signedUp()];
      await WebAccountsDB.approve(player.id, "staff", 1);
      expect(await WebAccountsDB.forget(waiting.id)).toBe(true);
      expect(await WebAccountsDB.find(waiting.id)).toBeUndefined();
      expect(await db.$count(webLoginCodes, eq(webLoginCodes.email, waiting.email))).toBe(0);
      expect(await WebAccountsDB.forget(player.id)).toBe(false);
      expect(await WebAccountsDB.find(player.id)).toBeDefined();
    });

    test("and about one whose player was already deleted", async () => {
      const { id, email } = await signedUp();
      await WebAccountsDB.approve(id, "staff", 1);
      await deleteCascade("users", sql`id = ${(await UsersDB.findAccount("web", id))!.id}`);
      expect(await WebAccountsDB.forget(id)).toBe(true);
      expect(await db.$count(webAccounts, eq(webAccounts.email, email))).toBe(0);
    });

    test("/link moves it along with its login", async () => {
      const { id } = await signedUp();
      await WebAccountsDB.approve(id, "staff", 1);
      const web = (await UsersDB.findAccount("web", id))!;
      const tg = await fx.user({ displayName: "Test Web Tg", platform: "telegram" });
      const token = (await PlayerSessionsDB.create("web", id))!;
      expect(await UsersDB.mergeUsers(tg.id, web.id)).toBe("ok");
      expect((await PlayerSessionsDB.resolve(token))!.user.id).toBe(tg.id);
    });
  });
});
