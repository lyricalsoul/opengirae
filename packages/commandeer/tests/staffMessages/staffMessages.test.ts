import { test, expect, describe, beforeAll, beforeEach, afterAll } from "bun:test";
import { DBOS } from "@dbos-inc/dbos-sdk";
import { bootstrapCommandeerWorkers, fakeCtx, sentMessages, TestFixtures, waitFor } from "@girae/tests";
import { db } from "@girae/database/index";
import { auditLogs } from "@girae/database/schemas/audit";
import { rarities, userCards } from "@girae/database/schemas/cards";
import { CardsDB } from "@girae/database/cards";
import { eq } from "drizzle-orm";
import DarCommand from "../../commands/admin/dar";
import TirarCommand from "../../commands/admin/tirar";
import HipotecaCommand from "../../commands/admin/hipoteca";

describe("what a staff command tells the player is in the player's language", () => {
  const fx = new TestFixtures();
  const staff = `test-staff-messages-${Date.now()}`, player = `${staff}-player`;
  let playerId: number, card: NonNullable<Awaited<ReturnType<typeof CardsDB.getCardWithDetails>>>;

  beforeAll(async () => {
    await bootstrapCommandeerWorkers();
    const staffId = (await fx.user({ displayName: "Test Staff", platform: "telegram", platformId: staff })).id;
    playerId = (await fx.user({ displayName: "Test Player", platform: "telegram", platformId: player, language: "en" })).id;
    const legendary = (await db.select({ id: rarities.id }).from(rarities).where(eq(rarities.name, "Lendário")))[0]!.id;
    card = (await CardsDB.getCardWithDetails((await fx.card({ name: "Test Staff Card", rarityId: legendary })).id))!;
    fx.onCleanup(async () => {
      await db.delete(userCards).where(eq(userCards.userId, playerId));
      await db.delete(auditLogs).where(eq(auditLogs.actorUserId, staffId));
    });
  });
  beforeEach(() => { sentMessages.length = 0; });
  afterAll(() => fx.cleanup());

  const ctx = (name: string, workflowID?: string) => fakeCtx({ name, authorId: staff, platform: "telegram", workflowID });
  const received = (text: string) =>
    waitFor(() => sentMessages.some(m => m.chatId === player && String(m.text).replace(/<\/?\w+>/g, "").includes(text)), { timeoutMs: 3000, label: text });

  test("/dar and /tirar", async () => {
    await DarCommand.giveCoins(ctx("dar"), { amount: 2000, target: player });
    await received("The staff gave you 2,000 coins");
    await TirarCommand.takeCoins(ctx("tirar"), { amount: 1, target: player });
    await received("The staff took 1 coin from you");
    await DarCommand.giveGiros(ctx("dar"), { amount: 1, target: player });
    await received("The staff gave you 1 draw");
    await TirarCommand.takeGiros(ctx("tirar"), { amount: 1, target: player });
    await received("The staff took 1 draw from you");
    await DarCommand.giveCard(ctx("dar"), { amount: 2, card, target: player });
    await received("The staff gave you");
    await TirarCommand.takeCard(ctx("tirar"), { amount: 1, card, target: player });
    await received("The staff took");
  });

  test("/hipoteca", async () => {
    for (const text of ["The staff is holding your legendary cards for now", "Your legendary cards are back"]) {
      const workflowID = Bun.randomUUIDv7();
      const handle = await DBOS.startWorkflow(HipotecaCommand, { workflowID }).execute(ctx("hipoteca", workflowID), { target: player });
      await DBOS.send(workflowID, { value: true }, "hipoteca:confirm");
      await handle.getResult();
      await received(text);
    }
  });
});
