import { afterEach, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { Glob } from "bun";
import { DBOS } from "@dbos-inc/dbos-sdk";
import { awaitRecv, bootstrapCommandeerWorkers, fakeCtx, sentMessages, TestFixtures, waitFor } from "@girae/tests";
import { NotificationsDB, type Notice } from "@girae/database/notifications";
import { UsersDB } from "@girae/database/users";
import ConectarCommand from "../../commands/main/conectar";
import { emitCardsNew } from "../../loaders/hooks";
import { answerConnect } from "../../services/users/connectAnswer";
import { dmUser, hookTarget } from "../../services/users/dm";

describe("the list of notifications", () => {
  let fx: TestFixtures;
  const player = async (platform: "telegram" | "web") => {
    const platformId = `test-notices-${Bun.randomUUIDv7()}`;
    return { ...(await fx.user({ displayName: `Test Notices ${platform}`, platform, platformId })), platformId };
  };
  const noticesOf = async (userId: number) => (await NotificationsDB.list(userId, 10)).map(n => n.notice);
  const last = async <K extends Notice["kind"]>(userId: number, kind: K) =>
    (await NotificationsDB.list(userId, 10)).find(n => n.notice.kind === kind) as { id: number; notice: Extract<Notice, { kind: K }> } | undefined;

  beforeAll(() => bootstrapCommandeerWorkers());
  beforeEach(() => { fx = new TestFixtures(); sentMessages.length = 0; });
  afterEach(() => fx.cleanup());

  test("gets what the bot says in private, with a chat or without one", async () => {
    const [tg, web] = [await player("telegram"), await player("web")];
    expect(await dmUser(tg.id, { kind: "cardsHeld" }, () => "hi there")).toBe(true);
    expect(await dmUser(web.id, { kind: "cardsHeld" }, () => "hi there")).toBe(false);
    expect(await dmUser(web.id, "saved", () => "hi there")).toBe(false);
    expect([await noticesOf(tg.id), await noticesOf(web.id)]).toEqual([[{ kind: "cardsHeld" }], [{ kind: "cardsHeld" }]]);
    await waitFor(() => sentMessages.some(m => String(m.chatId) === tg.platformId), { label: "the message" });
  });

  test("a finished collection is there for a player with no chat too", async () => {
    const web = await player("web");
    const { id, name, platform } = await hookTarget(web.id);
    await emitCardsNew(web.id, id, name, platform, [{ cardId: 1, previousCount: 0, newCount: 1, completedSubcategories: [{ subcategoryId: 7, subcategoryName: "X", coinsAwarded: 500 }] }]);
    expect(await noticesOf(web.id)).toEqual([{ kind: "collection", subcategoryId: 7, coins: 500 }]);
    expect(sentMessages).toEqual([]);
  });

  describe("/conectar to an account with no chat", () => {
    const ask = async () => {
      const [me, web] = [await player("telegram"), await player("web")];
      const workflowID = Bun.randomUUIDv7();
      const handle = await DBOS.startWorkflow(ConectarCommand, { workflowID }).execute(fakeCtx({ name: "conectar", authorId: me.platformId, args: [String(web.id)], platform: "telegram", workflowID }), { id: web.id });
      await awaitRecv(workflowID);
      const question = (await last(web.id, "connectAsk"))!;
      return { me, web, handle, workflowID, question };
    };

    test("is accepted on the site, by that account only", async () => {
      const { me, web, handle, question } = await ask();
      expect(question.notice).toMatchObject({ by: me.id });
      expect(question.notice.until).toBeGreaterThan(Date.now() + 23 * 60 * 60 * 1000);
      expect(await answerConnect({ userId: me.id, noticeId: question.id, accept: true })).toBe("gone");
      expect(await UsersDB.getConnectedAccounts(me.id)).toHaveLength(1);

      const answers = await Promise.all([true, false, true].map(accept => answerConnect({ userId: web.id, noticeId: question.id, accept })));
      await handle.getResult();
      // three clicks at once: one of them is the answer, and the others hear it
      expect(new Set(answers.filter(a => a !== "gone")).size).toBe(1);
      expect(answers).toContain((await UsersDB.getConnectedAccounts(me.id)).length === 2 ? "ok" : "refused");
      expect((await last(web.id, "connectAsk"))!.notice.closed).toBe(true);
      expect(await answerConnect({ userId: web.id, noticeId: question.id, accept: true })).toBe("gone");
    });

    test("tells whoever asked when it's refused", async () => {
      const { me, web, handle, question } = await ask();
      expect(await answerConnect({ userId: web.id, noticeId: question.id, accept: false })).toBe("refused");
      await handle.getResult();
      expect(await UsersDB.getConnectedAccounts(me.id)).toHaveLength(1);
      expect((await last(me.id, "connectRefused"))!.notice.by).toBe(web.id);
    });

    test("stops asking once a deploy cancelled it", async () => {
      const { web, workflowID, question } = await ask();
      await DBOS.cancelWorkflow(workflowID);
      expect(await answerConnect({ userId: web.id, noticeId: question.id, accept: true })).toBe("gone");
      expect((await last(web.id, "connectAsk"))!.notice.closed).toBe(true);
    });
  });

  // a private message sent by hand is missing from the site, and nobody would notice. use dmUser, or save the notice next to it and add the file here
  test("whoever writes to one player without dmUser is on this list", async () => {
    const byHand = new Set<string>();
    const root = new URL("../../", import.meta.url).pathname;
    for await (const file of new Glob("{commands,services,hooks}/**/*.ts").scan(root)) {
      const code = await Bun.file(root + file).text();
      if (/\b(buildCtx|dmCtx)\(/.test(code)) byHand.add(file);
    }
    const savesItself = ["commands/cards/upload.ts", "commands/main/conectar.ts", "commands/main/pix.ts", "hooks/cativeiroNotify.ts", "services/cards/collectionCompletion.ts", "services/donations/donate.ts", "services/prestige/ascension.ts"];
    const toGroups = ["commands/main/clear.ts", "services/cards/contentAnnouncements.ts", "services/cards/wanted.ts", "services/discoteca/discotecaAnnouncements.ts", "services/vanity/vanityAnnouncements.ts"];
    expect([...byHand].sort()).toEqual([...savesItself, ...toGroups, "services/syntheticCtx.ts", "services/users/dm.ts"].sort());
    for (const file of savesItself) expect(await Bun.file(root + file).text(), file).toContain("NotificationsDB.add(");
  });
});
