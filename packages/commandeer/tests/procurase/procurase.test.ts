import { test, expect, describe, beforeEach, afterEach, beforeAll } from "bun:test";
import { DBOS } from "@dbos-inc/dbos-sdk";
import { TestFixtures, awaitRecv, bootstrapCommandeerWorkers, fakeCtx, seedWanted, seedWantedFunds, sentMessages, setWantedFunds, waitFor } from "@girae/tests";
import { repliesIn } from "@girae/common/replies";
import { db } from "@girae/database/index";
import { WANTED_REWARD } from "@girae/database/constants";
import { userCards } from "@girae/database/schemas/cards";
import { wantedClaims } from "@girae/database/schemas/wanted";
import { UsersDB } from "@girae/database/users";
import { and, eq } from "drizzle-orm";
import ProcuraSeCommand from "../../commands/cards/procurase";
import { announceWanted, wantedLine } from "../../services/cards/wanted";

describe("/procurase", () => {
  let fx: TestFixtures;
  let author: string, userId: number, cardId: number;
  const say = repliesIn('pt');

  beforeAll(() => bootstrapCommandeerWorkers());
  beforeEach(async () => {
    fx = new TestFixtures();
    author = `test-procurase-${Bun.randomUUIDv7()}`;
    userId = (await fx.user({ displayName: "Test Procura", platform: 'telegram', platformId: author })).id;
    const categoryId = (await fx.category({ name: `Procura ${Bun.randomUUIDv7()}` })).id;
    const subcategoryId = (await fx.subcategory({ categoryId, name: "Abandonada" })).id;
    cardId = (await fx.card({ name: "Card Sumido", subcategoryId })).id;
    await seedWantedFunds(fx, WANTED_REWARD);
    fx.onCleanup(async () => {
      await db.delete(wantedClaims).where(eq(wantedClaims.userId, userId));
      await db.delete(userCards).where(eq(userCards.userId, userId));
    });
  });
  afterEach(() => fx.cleanup());

  const coins = async () => (await UsersDB.getUserById(userId))!.coins;
  const owned = async () => (await db.select().from(userCards).where(and(eq(userCards.userId, userId), eq(userCards.cardId, cardId))))[0]?.count ?? 0;
  const replyWith = async (start: number, text: string) => {
    await waitFor(() => sentMessages.slice(start).some(m => (m.text ?? '').includes(text)), { label: text });
    return sentMessages.slice(start).find(m => (m.text ?? '').includes(text))!;
  };
  const show = async (text: string) => {
    const start = sentMessages.length;
    await ProcuraSeCommand.execute(fakeCtx({ name: 'procurase', authorId: author, platform: 'telegram' }));
    return JSON.stringify(await replyWith(start, text));
  };
  async function handIn(meanwhile?: () => Promise<unknown>, answer = true) {
    const workflowID = Bun.randomUUIDv7();
    const handle = await DBOS.startWorkflow(ProcuraSeCommand, { workflowID }).handIn(fakeCtx({ name: 'procurase', authorId: author, platform: 'telegram', workflowID }));
    if (meanwhile) { await awaitRecv(workflowID); await meanwhile(); }
    await DBOS.send(workflowID, { value: answer }, 'procurase:confirm');
    await handle.getResult();
  }

  test("the button only shows to someone who can hand the card in", async () => {
    await seedWanted(fx, cardId);
    const without = await show('PROCURA-SE!');
    expect(without).toContain('100.000');
    expect(without).toContain('4 dias');
    expect(without).toContain('Você não tem esse card');
    expect(without).not.toContain('cmd:procurase');
    await fx.ownCard(userId, cardId, 1);
    expect(await show('PROCURA-SE!')).toContain('cmd:procurase:entregar');
    await setWantedFunds(0);
    const broke = await show('ficou sem moedas');
    expect(broke).not.toContain('cmd:procurase');
  });

  test("a yes hands in the card, and a second try is refused", async () => {
    await seedWanted(fx, cardId);
    await fx.ownCard(userId, cardId, 2);
    const had = await coins();
    let start = sentMessages.length;
    await handIn();
    expect(await owned()).toBe(1);
    expect(await coins()).toBe(had + WANTED_REWARD);
    await replyWith(start, 'Card entregue!');
    start = sentMessages.length;
    await handIn();
    await replyWith(start, 'já entregou');
    expect(await owned()).toBe(1);
  });

  test("a no keeps the card", async () => {
    await seedWanted(fx, cardId);
    await fx.ownCard(userId, cardId, 1);
    await handIn(undefined, false);
    expect(await owned()).toBe(1);
  });

  test("losing the card between the question and the yes pays nothing", async () => {
    await seedWanted(fx, cardId);
    await fx.ownCard(userId, cardId, 1);
    const had = await coins();
    await handIn(() => db.delete(userCards).where(eq(userCards.userId, userId)));
    expect(await coins()).toBe(had);
  });

  test("a draw points at the command only while it's worth it", async () => {
    const line = () => wantedLine(say, userId, [{ id: cardId, name: 'Card Sumido' }]);
    await seedWanted(fx, cardId);
    await fx.ownCard(userId, cardId, 2);
    expect(await line()).toContain('O card **Card Sumido** está sendo procurado!');
    expect(await wantedLine(say, userId, [{ id: -1, name: 'Outro' }])).toBe('');
    await handIn();
    await setWantedFunds(WANTED_REWARD);
    expect(await line()).toBe('');
  });

  test("the announcement shows the card and how to hand it in", async () => {
    const start = sentMessages.length;
    // picked a moment after midnight, like the real job
    await announceWanted('-1001', undefined, await seedWanted(fx, cardId, { endsAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000 - 5000) }));
    const sent = await replyWith(start, 'Card Sumido');
    expect(sent.text).toContain('Use /procurase');
    expect(sent.text).toContain('7 dias');
  });
});
