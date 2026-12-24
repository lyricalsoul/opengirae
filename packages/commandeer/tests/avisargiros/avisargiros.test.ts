import { test, expect, describe, beforeAll, beforeEach, afterAll } from "bun:test";
import { bootstrapCommandeerWorkers, fakeCtx, lastReply, sentMessages, TestFixtures, waitFor } from "@girae/tests";
import { db } from "@girae/database/index";
import { users } from "@girae/database/schemas/users";
import { UsersDB } from "@girae/database/users";
import { eq } from "drizzle-orm";
import AvisarGirosCommand from "../../commands/main/avisargiros";
import GirarAutoCommand from "../../commands/cards/girarauto";
import { sendDrawsFull } from "../../services/gacha/drawsAlert";

describe("the alert for when all draws are back", () => {
  const fx = new TestFixtures();
  const platformId = `test-draws-alert-${Bun.randomUUIDv7()}`;
  let userId: number;

  const isOn = async () => (await UsersDB.getUserById(userId))!.notifyDrawsFull;
  const buttons = (message: unknown) => JSON.stringify(message);

  beforeAll(async () => {
    await bootstrapCommandeerWorkers();
    userId = (await fx.user({ displayName: "Test Draws Alert", platform: "telegram", platformId })).id;
  });
  beforeEach(async () => {
    sentMessages.length = 0;
    await db.update(users).set({ notifyDrawsFull: false, usedDraws: 24, maxDraws: 24 }).where(eq(users.id, userId));
  });
  afterAll(() => fx.cleanup());

  test("is off until the player asks, and the command turns it on and off", async () => {
    expect(await isOn()).toBe(false);
    await AvisarGirosCommand.execute(fakeCtx({ name: "avisargiros", authorId: platformId, platform: "telegram" }));
    expect(await isOn()).toBe(true);
    await AvisarGirosCommand.execute(fakeCtx({ name: "avisargiros", authorId: platformId, platform: "telegram" }));
    expect(await isOn()).toBe(false);
  });

  test("running out of draws offers it, unless it is already on", async () => {
    const run = () => GirarAutoCommand.execute(fakeCtx({ name: "girarauto", authorId: platformId, args: ["1"], platform: "telegram" }));
    await run();
    expect(buttons(await lastReply(sentMessages))).toContain("qv:draws-alert:on");

    await UsersDB.setNotifyDrawsFull(userId, true);
    sentMessages.length = 0;
    await run();
    expect(buttons(await lastReply(sentMessages))).not.toContain("qv:draws-alert");
  });

  test("the button sets what it says, however many times it is pressed", async () => {
    await AvisarGirosCommand.setAlert("on", platformId, "telegram");
    await AvisarGirosCommand.setAlert("on", platformId, "telegram");
    expect(await isOn()).toBe(true);
    await AvisarGirosCommand.setAlert("off", platformId, "telegram");
    expect(await isOn()).toBe(false);
  });

  test("the DM says how many draws there are, with a way to draw and a way to stop", async () => {
    await sendDrawsFull([userId]);
    const dm = await waitFor(() => sentMessages.find(m => String(m.chatId) === platformId), { label: "draws full DM" });
    expect(String(dm.text)).toContain("24");
    expect((dm as any).disableNotification).toBe(false); // every other text goes out silent
    expect(buttons(dm)).toContain("cmd:girar");
    expect(buttons(dm)).toContain("qv:draws-alert:off");
  });

  test("the hourly job sends it", async () => {
    expect(await Bun.file(new URL("../../cron.ts", import.meta.url)).text()).toContain("sendDrawsFull(");
  });
});
