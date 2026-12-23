import { test, expect, describe, beforeAll, afterAll, spyOn } from "bun:test";
import { bootstrapCommandeerWorkers, fakeCtx, TestFixtures } from "@girae/tests";
import { DBOS } from "@dbos-inc/dbos-sdk";
import { rawClient } from "@girae/common/queue";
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
    const merge = spyOn(UsersDB, "mergeUsers").mockRejectedValueOnce(new Error("boom")).mockResolvedValue(undefined as never);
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
});
