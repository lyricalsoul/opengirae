import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { TestFixtures } from "@girae/tests";
import { eq, inArray } from "drizzle-orm";
import { db } from "../../index";
import { BlocksDB } from "../../blocks";
import { REPORTS_PER_DAY } from "../../reportRules";
import { NotificationsDB } from "../../notifications";
import { MessagesDB, ReportsDB } from "../../reports";
import { auditLogs } from "../../schemas/audit";
import { giftMessages, reportDecisions, reports } from "../../schemas/reports";
import { linkedAccounts, userProfiles, users } from "../../schemas/users";
import { UsersDB } from "../../users";

describe("reports", () => {
  let fx: TestFixtures;
  let caio: number, bia: number, nina: number;

  beforeEach(async () => {
    fx = new TestFixtures();
    [caio, bia, nina] = [(await fx.user({ displayName: "Test Report Caio" })).id, (await fx.user({ displayName: "Test Report Bia" })).id, (await fx.user({ displayName: "Test Report Nina" })).id];
  });
  afterEach(() => fx.cleanup());

  const send = (from: number, to: number, text = "giros de graça em outro site") => MessagesDB.save(from, to, text, { coins: 1 });
  const user = async (id: number) => (await UsersDB.getUserById(id))!;

  test("a message doesn't go to who blocked, who turned messages off, or from who is silenced", async () => {
    expect(await send(caio, bia)).toBeNumber();
    await UsersDB.setReceiveMessages(bia, false);
    expect(await send(caio, bia)).toBeNull();
    await UsersDB.setReceiveMessages(bia, true);
    await BlocksDB.block(bia, caio);
    expect([await send(caio, bia), await send(bia, caio)]).toEqual([null, null]);
    await db.update(users).set({ mutedUntil: new Date(Date.now() + 60_000) }).where(eq(users.id, caio));
    expect(await send(caio, nina)).toBeNull();
    await db.update(users).set({ mutedUntil: new Date(Date.now() - 60_000) }).where(eq(users.id, caio));
    expect(await send(caio, nina)).toBeNumber();
  });

  test("only who received a message can report it, once, and up to the daily limit", async () => {
    const id = (await send(caio, bia))!;
    expect([await ReportsDB.create(nina, id, 'scam'), await ReportsDB.create(caio, id, 'scam'), await ReportsDB.create(bia, 0, 'scam')]).toEqual(['gone', 'gone', 'gone']);
    await Promise.all([ReportsDB.create(bia, id, 'scam'), ReportsDB.create(bia, id, 'other')]);
    expect(await db.$count(reports, eq(reports.reportedId, caio))).toBe(1);
    expect(await MessagesDB.received(bia, [id])).toMatchObject([{ id, reported: true }]);
    expect(await MessagesDB.received(nina, [id])).toEqual([]);

    const more: number[] = [];
    for (let i = 0; i < REPORTS_PER_DAY; i++) more.push((await send(caio, bia, `outra ${i}`))!);
    const results = await Promise.all(more.map(m => ReportsDB.create(bia, m, 'scam')));
    expect(results.filter(r => r !== 'gone' && r.result === 'limit')).toHaveLength(1);
  });

  test("the staff sees the messages with who reported, and nobody else's", async () => {
    const first = (await send(caio, bia))!;
    await send(bia, caio, "que site é esse?");
    await send(caio, nina, "GIROS de graça em outro site");
    await send(caio, nina, "oi, tudo bem?");
    await ReportsDB.create(bia, first, 'scam');

    const seen = (await ReportsDB.detail(caio))!;
    expect(seen.talk.map(m => [m.text, m.theirs, m.reported])).toEqual([["giros de graça em outro site", false, true], ["que site é esse?", true, false]]);
    expect(seen.same.map(s => s.name)).toEqual(["Test Report Nina"]);
    expect(JSON.stringify(seen)).not.toContain("oi, tudo bem?");
    expect(seen.about).toMatchObject({ messages: 3, people: 2, blockedBy: 0 });
    // asking for someone who didn't report shows who did
    expect((await ReportsDB.detail(caio, nina))!.other!.id).toBe(bia);

    // a deleted message is still in the report
    await db.delete(giftMessages).where(eq(giftMessages.id, first));
    expect((await ReportsDB.detail(caio))!.talk[0]).toMatchObject({ text: "giros de graça em outro site", reported: true });
  });

  test("an answer closes what was open, and counts for who reported", async () => {
    const [one, two] = [(await send(caio, bia))!, (await send(caio, nina))!];
    await ReportsDB.create(bia, one, 'scam');
    const upTo = (await ReportsDB.detail(caio))!.newest;
    await ReportsDB.create(nina, two, 'offense');

    // the second one came after the staff opened the page, so it stays open
    expect(await ReportsDB.decide(caio, { action: 'mute', days: 7 }, upTo, "renan")).toBe(true);
    expect(await ReportsDB.decide(caio, { action: 'ignore' }, upTo, "renan")).toBe(false);
    const left = (await ReportsDB.detail(caio))!;
    expect(left.reporters.map(r => r.name)).toEqual(["Test Report Nina"]);
    expect(left.history).toMatchObject([{ action: 'mute', days: 7, by: "renan", reasons: ['scam'] }]);
    const until = (await user(caio)).mutedUntil!;
    expect(Math.round((until.getTime() - Date.now()) / 86_400_000)).toBe(7);

    // a shorter one doesn't cut it
    await ReportsDB.decide(caio, { action: 'mute', days: 1 }, left.newest, "renan");
    expect((await user(caio)).mutedUntil).toEqual(until);

    const again = (await send(bia, caio, "volta aqui"))!;
    await ReportsDB.create(caio, again, 'other');
    await ReportsDB.decide(bia, { action: 'ignore' }, (await ReportsDB.detail(bia))!.newest, "renan");
    const third = (await send(bia, caio, "de novo"))!;
    await ReportsDB.create(caio, third, 'other');
    expect((await ReportsDB.detail(bia))!.reporters).toMatchObject([{ before: 1, accepted: 0 }]);
  });

  test("whoever reported is told what was found, once, and nothing about the punishment", async () => {
    await ReportsDB.create(bia, (await send(caio, bia))!, 'scam');
    await ReportsDB.create(bia, (await send(caio, bia, "de novo"))!, 'scam');
    await ReportsDB.create(nina, (await send(caio, nina))!, 'scam');
    await ReportsDB.decide(caio, { action: 'mute', days: 7 }, (await ReportsDB.detail(caio))!.newest, "renan");
    await ReportsDB.create(nina, (await send(bia, nina, "oi"))!, 'other');
    await ReportsDB.decide(bia, { action: 'ignore' }, (await ReportsDB.detail(bia))!.newest, "renan");
    const told = async (id: number) => (await NotificationsDB.list(id, 9)).map(n => n.notice);
    expect([await told(bia), await told(nina), await told(caio)]).toEqual([[{ kind: 'reportUpheld', by: caio }], [{ kind: 'reportDismissed', by: bia }, { kind: 'reportUpheld', by: caio }], []]);
  });

  test("banning saves the reason and the date, and lifting it clears both", async () => {
    await ReportsDB.create(bia, (await send(caio, bia))!, 'scam');
    await ReportsDB.decide(caio, { action: 'ban', reason: "Golpe" }, (await ReportsDB.detail(caio))!.newest, "renan");
    const banned = await user(caio);
    expect(banned).toMatchObject({ isBanned: true, banMessage: "Golpe" });
    expect(banned.bannedAt).toBeInstanceOf(Date);
    // changing the reason keeps the date
    expect((await UsersDB.setBanned(caio, true, "Outro"))!.bannedAt).toEqual(banned.bannedAt);
    expect(await UsersDB.setBanned(caio, false)).toMatchObject({ isBanned: false, banMessage: null, bannedAt: null });
  });

  test("old messages go away, except the ones with an open report", async () => {
    const [kept, gone] = [(await send(caio, bia))!, (await send(caio, bia, "oi"))!];
    await ReportsDB.create(bia, kept, 'scam');
    const old = new Date(Date.now() - 100 * 86_400_000);
    await db.update(giftMessages).set({ createdAt: old }).where(inArray(giftMessages.id, [kept, gone]));
    await ReportsDB.purge();
    expect((await MessagesDB.received(bia, [kept, gone])).map(m => m.id)).toEqual([kept]);
  });

  test("merging accounts carries messages and reports along", async () => {
    await ReportsDB.create(bia, (await send(caio, bia))!, 'scam');
    const main = (await fx.user({ displayName: "Test Report Main", platform: "discord" })).id;
    await UsersDB.mergeUsers(main, caio);
    expect((await ReportsDB.detail(main))!.reporters).toHaveLength(1);
    await UsersDB.undoLastMergeForUser(main, nina);
    fx.onCleanup(async () => {
      await db.delete(auditLogs).where(inArray(auditLogs.actorUserId, [main, nina]));
      await db.delete(linkedAccounts).where(eq(linkedAccounts.userId, caio));
      await db.delete(userProfiles).where(eq(userProfiles.userId, caio));
      await db.delete(users).where(eq(users.id, caio));
    });
    expect(await db.$count(reports, eq(reports.reportedId, caio))).toBe(1);
    expect(await db.$count(reportDecisions, eq(reportDecisions.userId, caio))).toBe(0);
  });

  test("a player can be reported without a message, with one report open at a time", async () => {
    const about = () => ReportsDB.createAboutPlayer(bia, caio, "scam");
    await Promise.all([about(), about()]);
    expect(await db.select({ messageId: reports.messageId, text: reports.text }).from(reports).where(eq(reports.reportedId, caio))).toEqual([{ messageId: null, text: expect.stringContaining("Test Report Caio") }]);
    expect(await ReportsDB.createAboutPlayer(bia, bia, "scam")).toBe("gone");
  });

  test("a player's page opens for others, but not when private, banned, their own or blocked by either", async () => {
    const opens = async () => [!!(await UsersDB.getVisible(caio, bia)), (await UsersDB.getVisibleAmong(caio, [bia, nina, caio])).sort()];
    const [all, notBia] = [[bia, nina].sort(), [nina]];
    expect(await opens()).toEqual([true, all]);
    expect(await UsersDB.getVisible(caio, caio)).toBeUndefined();
    for (const change of [{ privacyMode: true }, { isBanned: true }]) {
      await db.update(users).set(change).where(eq(users.id, bia));
      expect(await opens()).toEqual([false, notBia]);
      await db.update(users).set({ privacyMode: false, isBanned: false }).where(eq(users.id, bia));
    }
    for (const [a, b] of [[caio, bia], [bia, caio]] as const) {
      await BlocksDB.block(a, b);
      expect(await opens()).toEqual([false, notBia]);
      await BlocksDB.unblock(a, b);
    }
    expect(await opens()).toEqual([true, all]);
  });
});
