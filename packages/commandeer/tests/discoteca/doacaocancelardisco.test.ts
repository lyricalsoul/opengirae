import { test, expect, describe, beforeAll, afterAll } from "bun:test";
import { DBOS } from "@dbos-inc/dbos-sdk";
import { sentMessages, bootstrapCommandeerWorkers, fakeCtx, TestFixtures, waitFor } from "@girae/tests";
import DoacaoCancelarDiscoCommand from "../../commands/discoteca/doacaocancelardisco";

describe("/doacaocancelardisco", () => {
  const fx = new TestFixtures();
  const authorId = `${Date.now()}`;

  beforeAll(async () => {
    await bootstrapCommandeerWorkers();
    await fx.user({ displayName: "Test Cancel Donation Disco Staff", platform: 'telegram', platformId: authorId });
  });

  afterAll(() => fx.cleanup());

  // regression: the event name made the button data 66 bytes, and telegram refuses anything over 64
  test("shows its confirm buttons, and declining ends it", async () => {
    const ctx = fakeCtx({ name: 'doacaocancelardisco', authorId, platform: 'telegram' });
    const workflowID = ctx.workflowIDToBeAssigned;
    const handle = await DBOS.startWorkflow(DoacaoCancelarDiscoCommand, { workflowID }).execute(ctx, { auditLogId: 999999999 });

    const prompt = await waitFor(() => sentMessages.find(m => m.chatId === ctx.message.chat.id && m.text?.includes('999999999')), { timeoutMs: 3000 });
    const [, decline] = prompt.replyMarkup.inline_keyboard[0];
    const eventName = decline.callback_data.split('.')[1];
    await DBOS.send(workflowID, { value: false }, eventName);
    await handle.getResult();
  });
});
