import { test, expect, describe, beforeAll, afterAll, spyOn } from "bun:test";
import { awaitRecv, bootstrapCommandeerWorkers, fakeCtx, sentMessages, TestFixtures, waitFor } from "@girae/tests";
import { DBOS } from "@dbos-inc/dbos-sdk";
import { rawClient } from "@girae/common/queue";
import { eq } from "drizzle-orm";
import { db } from "@girae/database/index";
import { users } from "@girae/database/schemas/users";
import { UsersDB } from "@girae/database/users";
import LinkCommand from "../../commands/main/link";

describe("redeeming a /link code", () => {
  const fx = new TestFixtures();
  let initiatorUserId: number;
  const redeemer = `test-link-redeemer-${Date.now()}`;

  beforeAll(async () => {
    await bootstrapCommandeerWorkers();
    initiatorUserId = (await fx.user({ displayName: "Test Link Initiator" })).id;
    await fx.user({ displayName: "Test Link Redeemer", platform: "telegram", platformId: redeemer });
  });
  afterAll(() => fx.cleanup());

  const redeem = async (code: string) => {
    const workflowID = Bun.randomUUIDv7();
    const ctx = fakeCtx({ name: "link", authorId: redeemer, platform: "telegram", args: [code], workflowID });
    await (await DBOS.startWorkflow(LinkCommand, { workflowID }).execute(ctx, {})).getResult();
  };

  test("two redeems at once merge the accounts a single time, and a failed merge gives the code back", async () => {
    const code = "TST234";
    await rawClient.set(`link:code:${code}`, JSON.stringify({ initiatorUserId, primaryIsInitiator: true }), { EX: 60 });
    const merge = spyOn(UsersDB, "mergeUsers").mockRejectedValueOnce(new Error("boom")).mockResolvedValue('ok');
    try {
      await redeem(code);
      expect(await rawClient.exists(`link:code:${code}`)).toBe(1);
      merge.mockClear();
      await Promise.all([redeem(code), redeem(code)]);
      expect(merge).toHaveBeenCalledTimes(1);
      expect(await rawClient.exists(`link:code:${code}`)).toBe(0);
    } finally {
      merge.mockRestore();
      await rawClient.del(`link:code:${code}`);
    }
  });

  test("says which account can only be the main one because it ascended", async () => {
    const code = "TST567";
    await rawClient.set(`link:code:${code}`, JSON.stringify({ initiatorUserId, primaryIsInitiator: false }), { EX: 60 });
    await db.update(users).set({ prestige: 1 }).where(eq(users.id, initiatorUserId));
    await redeem(code);
    await waitFor(() => sentMessages.find(m => String((m as { text?: string }).text).includes(`<code>${initiatorUserId}</code>`) && String((m as { text?: string }).text).includes("já ascendeu")), { label: "refusal", timeoutMs: 3000 });
    expect(await UsersDB.getUserById(initiatorUserId)).toBeDefined();
  });

  test("two accounts on the same app: asks before merging, and a no sends to /conectar", async () => {
    const other = (await fx.user({ displayName: "Test Link Other", platform: "telegram", platformId: `test-link-other-${Date.now()}` })).id;
    const code = "TST892";
    await rawClient.set(`link:code:${code}`, JSON.stringify({ initiatorUserId: other, primaryIsInitiator: true }), { EX: 60 });
    const merge = spyOn(UsersDB, "mergeUsers").mockResolvedValue('ok');
    const answer = async (value: boolean) => {
      const workflowID = Bun.randomUUIDv7();
      const handle = await DBOS.startWorkflow(LinkCommand, { workflowID }).execute(fakeCtx({ name: "link", authorId: redeemer, platform: "telegram", args: [code], workflowID }), {});
      await awaitRecv(workflowID);
      expect(merge).not.toHaveBeenCalled();
      await DBOS.send(workflowID, { value }, "link:same");
      await handle.getResult();
    };
    try {
      await answer(false);
      expect(merge).not.toHaveBeenCalled();
      await waitFor(() => sentMessages.find(m => JSON.stringify(m).includes(`/conectar ${other}`)), { label: "the way to /conectar" });
      await answer(true);
      expect(merge).toHaveBeenCalledTimes(1);
    } finally {
      merge.mockRestore();
      await rawClient.del(`link:code:${code}`);
    }
  });
});
