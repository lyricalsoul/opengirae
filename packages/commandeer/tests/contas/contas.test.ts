import { test, expect, describe, beforeEach, beforeAll, afterEach } from "bun:test";
import { awaitRecv, bootstrapCommandeerWorkers, fakeCtx, sentMessages, TestFixtures, waitFor } from "@girae/tests";
import { DBOS } from "@dbos-inc/dbos-sdk";
import { eq } from "drizzle-orm";
import { db } from "@girae/database/index";
import { auditLogs } from "@girae/database/schemas/audit";
import { users } from "@girae/database/schemas/users";
import { CONNECT_REQUESTS_PER_DAY } from "@girae/database/constants";
import { SettingsDB } from "@girae/database/settings";
import { UsersDB } from "@girae/database/users";
import ConectarCommand from "../../commands/main/conectar";
import DesconectarCommand from "../../commands/main/desconectar";
import ContasCommand from "../../commands/main/contas";
import ColetarCommand from "../../commands/main/coletar";

const EVENT = "conectar:confirm";

describe("/conectar, /contas, /coletar and /desconectar", () => {
  let fx: TestFixtures;
  let me: { id: number; platformId: string };
  let other: { id: number; platformId: string };

  const player = async (displayName: string) => {
    const platformId = `test-contas-${Bun.randomUUIDv7()}`;
    const { id } = await fx.user({ displayName, platform: "telegram", platformId });
    await db.update(users).set({ maxDraws: 24, usedDraws: 0 }).where(eq(users.id, id));
    return { id, platformId };
  };
  const ctx = (authorId: string, args: string[] = [], workflowID?: string) =>
    fakeCtx({ name: "contas", authorId, args, platform: "telegram", ...(workflowID && { workflowID }) });
  const saidTo = (platformId: string, part: string) =>
    waitFor(() => sentMessages.find(m => String(m.chatId) === platformId && JSON.stringify(m).includes(part)), { label: `"${part}"` });
  const ask = async (from: typeof me, id: number) => {
    const workflowID = Bun.randomUUIDv7();
    const handle = await DBOS.startWorkflow(ConectarCommand, { workflowID }).execute(ctx(from.platformId, [String(id)], workflowID), { id });
    return { workflowID, handle };
  };
  const connected = async () => (await UsersDB.getConnectedAccounts(me.id)).length;

  beforeAll(() => bootstrapCommandeerWorkers());
  beforeEach(async () => {
    fx = new TestFixtures();
    sentMessages.length = 0;
    me = await player("Test Contas Me");
    other = await player("Test Contas Other");
  });
  afterEach(() => fx.cleanup());

  test("the other account is asked in its own chat, and nothing changes until it accepts", async () => {
    const { workflowID, handle } = await ask(me, other.id);
    await awaitRecv(workflowID);
    expect(JSON.stringify(await saidTo(other.platformId, "coletar"))).toContain("Test Contas Me");
    expect(await connected()).toBe(1);

    await DBOS.send(workflowID, { value: true }, EVENT);
    await handle.getResult();
    expect(await connected()).toBe(2);
    await saidTo("chat-1", "Test Contas Other");
  });

  test("while prestige is open, the request says what ascending does to both", async () => {
    const enabled = await SettingsDB.isPrestigeEnabled();
    await SettingsDB.setPrestigeEnabled(true);
    try {
      const { workflowID, handle } = await ask(me, other.id);
      await awaitRecv(workflowID);
      await saidTo(other.platformId, "/ascender");
      await DBOS.send(workflowID, { value: false }, EVENT);
      await handle.getResult();
    } finally {
      await SettingsDB.setPrestigeEnabled(enabled);
    }
  });

  test("refusing connects nobody, and the same request can't be sent again right away", async () => {
    const first = await ask(me, other.id);
    await DBOS.send(first.workflowID, { value: false }, EVENT);
    await first.handle.getResult();
    expect(await connected()).toBe(1);

    sentMessages.length = 0;
    await (await ask(me, other.id)).handle.getResult(); // ends by itself: nobody was asked
    expect(sentMessages.some(m => String(m.chatId) === other.platformId)).toBe(false);
  });

  test("one account can only ask a few others a day", async () => {
    for (let i = 0; i < CONNECT_REQUESTS_PER_DAY; i++) {
      const { workflowID, handle } = await ask(me, (await player(`Test Contas ${i}`)).id);
      await DBOS.send(workflowID, { value: false }, EVENT);
      await handle.getResult();
    }
    sentMessages.length = 0;
    await (await ask(me, other.id)).handle.getResult();
    expect(sentMessages.some(m => String(m.chatId) === other.platformId)).toBe(false);
    await saidTo("chat-1", String(CONNECT_REQUESTS_PER_DAY));
  }, 30_000);

  test("a request already waiting isn't sent twice", async () => {
    const first = await ask(me, other.id);
    await awaitRecv(first.workflowID);
    await (await ask(me, other.id)).handle.getResult();
    await DBOS.send(first.workflowID, { value: false }, EVENT);
    await first.handle.getResult();
    expect(sentMessages.filter(m => String(m.chatId) === other.platformId && JSON.stringify(m).includes("callback_data")).length).toBe(1);
  });

  test("can't connect to itself or to an id that doesn't exist", async () => {
    await (await ask(me, me.id)).handle.getResult();
    await (await ask(me, 2147483647)).handle.getResult();
    expect(await connected()).toBe(1);
  });

  test("/contas lists the accounts and offers to collect, /coletar moves the draws", async () => {
    await UsersDB.connectAccounts(me.id, other.id);
    await ContasCommand.execute(ctx(me.platformId));
    const list = JSON.stringify(await saidTo("chat-1", "cmd:coletar"));
    expect(list).toContain("Test Contas Other");
    expect(list).toContain("48 giros");

    await ColetarCommand.execute(ctx(me.platformId));
    const { maxDraws, usedDraws } = (await UsersDB.getUserById(me.id))!;
    expect(maxDraws - usedDraws).toBe(48);
  });

  test("/desconectar tells the account that was removed", async () => {
    await UsersDB.connectAccounts(me.id, other.id);
    await DesconectarCommand.execute(ctx(me.platformId, [String(other.id)]), { id: other.id });
    expect(await connected()).toBe(1);
    await saidTo(other.platformId, "Test Contas Me");
  });

  test("an account merged with /link shows in /contas, and /conectar says why it can't be connected", async () => {
    await UsersDB.mergeUsers(me.id, other.id);
    fx.onCleanup(async () => { await db.delete(auditLogs).where(eq(auditLogs.actorUserId, me.id)); });
    await ContasCommand.execute(ctx(me.platformId));
    expect(JSON.stringify(await saidTo("chat-1", "Juntadas"))).toContain("Test Contas Other");
    const { handle } = await ask(me, other.id);
    await handle.getResult();
    await saidTo("chat-1", "foi juntada a esta");
  });
});
