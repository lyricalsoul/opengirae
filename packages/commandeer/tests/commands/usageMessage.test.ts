import { test, expect, describe, beforeAll, afterAll } from "bun:test";
import { DBOS } from "@dbos-inc/dbos-sdk";
import { mockTelegram, bootstrapCommandeerWorkers, fakeCtx, TestFixtures, waitFor } from "@girae/tests";
import PixCommand from "../../commands/main/pix";
import DoarCommand from "../../commands/cards/doar";
import DoarDiscoCommand from "../../commands/discoteca/doardisco";

const { sentMessages } = mockTelegram();

describe("a workflow command called without its arguments explains its usage", () => {
  const fx = new TestFixtures();
  const author = `test-usage-${Date.now()}`;

  beforeAll(async () => {
    process.env.PORT = '0';
    await bootstrapCommandeerWorkers();
    await fx.user({ displayName: "Usage Author", platformId: author });
  });
  afterAll(() => fx.cleanup());

  test.each([PixCommand, DoarCommand, DoarDiscoCommand])("%p", async (command) => {
    const { name, usage } = command.info;
    const workflowID = `wf-usage-${name}-${Date.now()}`;
    const handle = await DBOS.startWorkflow(command, { workflowID })
      .execute(fakeCtx({ name, authorId: author, platform: 'telegram', workflowID }), { target: author });
    await handle.getResult();
    // looked up by text: late replies from other test files land in the same list
    await waitFor(() => sentMessages.some(m => m.text?.includes(Bun.escapeHTML(usage))), { timeoutMs: 3000, label: `the /${name} usage message` });
  });
});
