import { test, expect, describe, beforeEach, afterEach } from "bun:test";
import { sentMessages, bootstrapCommandeerWorkers, fakeCtx, waitFor } from "@girae/tests";
import SyncCommand from "../../commands/admin/sync";

describe("/sync", () => {
  const realFetch = globalThis.fetch;
  const devGuild = process.env.DISCORD_DEV_GUILD_ID;
  let calls: Record<string, { url: string; method?: string; body: any }>;
  let refuse: string | undefined;

  beforeEach(async () => {
    await bootstrapCommandeerWorkers();
    calls = {};
    refuse = undefined;
    process.env.DISCORD_DEV_GUILD_ID = "";
    globalThis.fetch = (async (input: any, init?: any) => {
      const url = String(input?.url ?? input);
      const platform = url.includes("discord.com") ? "discord" : url.includes("/setMyCommands") ? "telegram" : undefined;
      if (!platform) return realFetch(input, init);
      calls[platform] = { url, method: init?.method, body: JSON.parse(String(init?.body)) };
      if (refuse === platform) return Response.json({ ok: false, description: "nope", message: "nope", code: 50035 }, { status: 400 });
      return Response.json(platform === "telegram" ? { ok: true, result: true } : []);
    }) as typeof fetch;
  });
  afterEach(() => {
    globalThis.fetch = realFetch;
    process.env.DISCORD_DEV_GUILD_ID = devGuild ?? "";
  });

  async function sync() {
    const before = sentMessages.length;
    await SyncCommand.execute(fakeCtx({ name: "sync", authorId: "test-sync-staff", args: [], platform: "telegram" }));
    await waitFor(async () => sentMessages.length > before);
    return String(sentMessages.at(-1)!.text);
  }

  test("sends the public commands to both platforms, without the staff ones", async () => {
    const answer = await sync();
    const telegram = calls.telegram!.body.commands, discord = calls.discord!.body;
    for (const names of [telegram.map((c: any) => c.command), discord.map((c: any) => c.name)]) {
      expect(names).toContain("girar");
      expect(names).not.toContain("sync");
    }
    expect(calls.discord!.method).toBe("PUT");
    expect(calls.discord!.url).toEndWith("/commands");
    expect(calls.discord!.url).not.toContain("/guilds/");
    expect(answer).toContain(`✅ Telegram: <strong>${telegram.length}</strong> comandos`);
    expect(answer).toContain(`✅ Discord: <strong>${discord.length}</strong> comandos`);
  });

  test("one platform refusing doesn't stop the other, and the answer says which failed", async () => {
    refuse = "discord";
    expect(await sync()).toMatch(/✅ Telegram[^]*❌ Discord: .*nope/);
    refuse = "telegram";
    expect(await sync()).toMatch(/❌ Telegram: nope[^]*✅ Discord/);
  });

  test("only staff can run it", () => {
    expect(SyncCommand.info.guards).toEqual(["isAdmin"]);
  });
});
