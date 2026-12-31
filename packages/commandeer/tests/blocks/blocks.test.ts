import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { bootstrapCommandeerWorkers, fakeCtx, lastReply, sentMessages, TestFixtures } from "@girae/tests";
import { BlocksDB } from "@girae/database/blocks";
import { UsersDB } from "@girae/database/users";
import { db } from "@girae/database/index";
import { users } from "@girae/database/schemas/users";
import { inArray } from "drizzle-orm";
import PixCommand from "../../commands/main/pix";
import RepCommand from "../../commands/users/rep";
import DoarCommand from "../../commands/cards/doar";
import SimpleTradeCommand from "../../commands/cards/strade";

describe("commands between two people when one blocked the other", () => {
  const fx = new TestFixtures();
  const [blocker, blocked] = [`test-block-a-${Bun.randomUUIDv7()}`, `test-block-b-${Bun.randomUUIDv7()}`];
  let ids: number[];

  beforeAll(async () => {
    await bootstrapCommandeerWorkers();
    ids = [(await fx.user({ displayName: "Test Blocker", platform: 'telegram', platformId: blocker })).id, (await fx.user({ displayName: "Test Blocked", platform: 'telegram', platformId: blocked })).id];
    await db.update(users).set({ coins: 9000 }).where(inArray(users.id, ids));
    await BlocksDB.block(ids[0]!, ids[1]!);
  });
  afterAll(() => fx.cleanup());

  for (const [who, from, to] of [["the one who blocked", blocker, blocked], ["the one blocked", blocked, blocker]] as const) {
    test(`${who} gets the same answer from all of them, and nothing moves`, async () => {
      for (const [name, run] of [
        ['pix', (ctx: ReturnType<typeof fakeCtx>) => PixCommand.execute(ctx, { target: to, amountRaw: '1000' })],
        ['rep', (ctx: ReturnType<typeof fakeCtx>) => RepCommand.execute(ctx, { target: to })],
        ['doar', (ctx: ReturnType<typeof fakeCtx>) => DoarCommand.execute(ctx, { target: to, cardsRaw: '1' })],
        ['strade', (ctx: ReturnType<typeof fakeCtx>) => SimpleTradeCommand.execute(ctx, { target: to, myCard: { id: 1 }, theirCard: { id: 2 } })],
      ] as const) {
        const startIndex = sentMessages.length;
        await run(fakeCtx({ name, authorId: from, platform: 'telegram' }));
        expect(JSON.stringify(await lastReply(sentMessages, { startIndex }))).toContain('Não será possível fazer isso com essa pessoa.');
      }
      expect(await Promise.all(ids.map(async id => (await UsersDB.getUserById(id))!.coins))).toEqual([9000, 9000]);
    });
  }
});
