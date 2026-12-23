import { test, expect, describe, beforeAll, beforeEach, afterAll } from "bun:test";
import { DBOS } from "@dbos-inc/dbos-sdk";
import { bootstrapCommandeerWorkers, fakeCtx, sentMessages, TestFixtures, waitFor } from "@girae/tests";
import { db } from "@girae/database/index";
import { auditLogs } from "@girae/database/schemas/audit";
import { userCards } from "@girae/database/schemas/cards";
import { userDiscoteca } from "@girae/database/schemas/discoteca";
import { AuditDB } from "@girae/database/audit";
import { DiscotecaDB } from "@girae/database/discoteca";
import { inArray } from "drizzle-orm";
import DoacoesCommand from "../../commands/admin/doacoes";
import DoacaoCancelarCommand from "../../commands/admin/doacaocancelar";
import DoacoesDiscoCommand from "../../commands/discoteca/doacoesdisco";
import DoacaoCancelarDiscoCommand from "../../commands/discoteca/doacaocancelardisco";

describe("the donation history and undoing a donation, for cards and the discoteca", () => {
  const fx = new TestFixtures();
  const id = `test-doacoes-${Date.now()}`;
  const donor = `${id}-donor`, recipient = `${id}-recipient`;
  let donorId: number, cardLog: number, discoLog: number;

  beforeAll(async () => {
    await bootstrapCommandeerWorkers();
    const staffId = (await fx.user({ displayName: "Test Staff", platform: "telegram", platformId: id })).id;
    donorId = (await fx.user({ displayName: "Test Donor", platform: "telegram", platformId: donor, language: "en" })).id;
    const recipientUserId = (await fx.user({ displayName: "Test Recipient", platform: "telegram", platformId: recipient })).id;
    const cardId = (await fx.card({ name: "Test Donated Card" })).id;
    const entryId = (await fx.discotecaEntry({ name: "Test Donated Album", type: "album" })).id;
    await fx.ownCard(recipientUserId, cardId, 2);
    await DiscotecaDB.addUserDiscoteca(recipientUserId, entryId);
    cardLog = (await AuditDB.log(donorId, "card.doar", { recipientUserId, cards: [{ cardId, count: 2 }] }))!.id;
    discoLog = (await AuditDB.log(donorId, "discoteca.doar", { recipientUserId, entries: [{ entryId, count: 1 }] }))!.id;
    fx.onCleanup(async () => {
      const ids = [staffId, donorId, recipientUserId];
      await db.delete(auditLogs).where(inArray(auditLogs.actorUserId, ids));
      await db.delete(userCards).where(inArray(userCards.userId, ids));
      await db.delete(userDiscoteca).where(inArray(userDiscoteca.userId, ids));
    });
  });
  beforeEach(() => { sentMessages.length = 0; });
  afterAll(() => fx.cleanup());

  const ctx = (name: string, workflowID?: string) => fakeCtx({ name, authorId: id, platform: "telegram", chatId: id, workflowID });
  const text = (m: (typeof sentMessages)[number]) => String(m.text).replace(/<[^>]+>/g, "");
  const received = (chatId: string, ...parts: string[]) =>
    waitFor(() => sentMessages.some(m => m.chatId === chatId && parts.every(p => text(m).includes(p))), { timeoutMs: 3000, label: parts.join(" + ") });

  test("the history names the items and how to undo each donation", async () => {
    await DoacoesCommand.execute(ctx("doacoes"), { target: donor });
    await received(id, "Doações feitas (1)", "Test Donated Card (2x)", `/doacaocancelar ${cardLog}`);
    await DoacoesDiscoCommand.execute(ctx("doacoesdisco"), { target: donor, target2: recipient });
    await received(id, "💽 Test Donated Album", `/doacaocancelardisco ${discoLog}`);
  });

  test("the donor hears about it in their language, for both", async () => {
    for (const [command, auditLogId, event, item] of [
      [DoacaoCancelarCommand, () => cardLog, "doacaocancelar:confirm", "Test Donated Card (2x)"],
      [DoacaoCancelarDiscoCommand, () => discoLog, "cancelardisco:confirm", "Test Donated Album"],
    ] as const) {
      const workflowID = Bun.randomUUIDv7();
      const handle = await DBOS.startWorkflow(command, { workflowID }).execute(ctx("doacaocancelar", workflowID), { auditLogId: auditLogId() });
      await DBOS.send(workflowID, { value: true }, event);
      await handle.getResult();
      await received(donor, "The staff undid your donation", item);
    }
    await DoacoesCommand.execute(ctx("doacoes"), { target: donor });
    await received(id, "revertida por Test Staff");
  });
});
