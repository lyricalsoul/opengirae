import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { DBOS } from "@dbos-inc/dbos-sdk";
import { bootstrapCommandeerWorkers, fakeCtx, sentMessages, TestFixtures } from "@girae/tests";
import { CardsDB } from "@girae/database/cards";
import { DiscotecaDB } from "@girae/database/discoteca";
import FavgeneroCommand from "../../commands/discoteca/favgenero";
import QueroCommand from "../../commands/cards/quero";
import { collectionGoals, genreGoals } from "../../services/goals";

describe("/quero limpar", () => {
  const fx = new TestFixtures();
  const authorId = `test-quero-clear-${Date.now()}`;
  let userId: number, collections: number[], genre: number;

  beforeAll(async () => {
    await bootstrapCommandeerWorkers();
    userId = (await fx.user({ displayName: "Test Quero Clear", platform: 'telegram', platformId: authorId })).id;
    const categoryId = (await fx.category({ name: `Test Quero Clear ${Date.now()}` })).id;
    collections = [(await fx.subcategory({ categoryId, name: "Test Clear A" })).id, (await fx.subcategory({ categoryId, name: "Test Clear B" })).id];
    genre = (await fx.discotecaSubcategory({ name: `Test Clear Genre ${Date.now()}` })).id;
    fx.onCleanup(async () => {
      await CardsDB.removeFromGoals(userId, collections);
      await DiscotecaDB.removeFromGoals(userId, genre);
    });
  });
  afterAll(() => fx.cleanup());

  const run = async (command: typeof QueroCommand | typeof FavgeneroCommand, arg: string, answer: boolean) => {
    const workflowID = Bun.randomUUIDv7();
    const { name } = command.info;
    const handle = await DBOS.startWorkflow(command, { workflowID }).execute(fakeCtx({ name, authorId, platform: 'telegram', workflowID, args: [arg] }));
    await DBOS.send(workflowID, { value: answer }, `${name}:clear`);
    await handle.getResult();
  };

  test("empties the list only after a yes, with any of the three words", async () => {
    await CardsDB.addToGoals(userId, collections);
    await run(QueroCommand, 'limpar', false);
    expect(await collectionGoals.mine(userId)).toHaveLength(2);

    for (const word of ['limpar', 'CLEAR', 'clean']) {
      await CardsDB.addToGoals(userId, collections);
      await run(QueroCommand, word, true);
      expect(await collectionGoals.mine(userId)).toEqual([]);
    }
  });

  test("with nothing on the list it says so instead of asking", async () => {
    await QueroCommand.execute(fakeCtx({ name: 'quero', authorId, platform: 'telegram', args: ['limpar'] }));
    expect(sentMessages.at(-1)!.text ?? sentMessages.at(-1)!.content).toContain("já está vazia");
  });

  test("/favgenero has it too, and leaves the collections alone", async () => {
    await CardsDB.addToGoals(userId, collections);
    await DiscotecaDB.addToGoals(userId, genre);
    await run(FavgeneroCommand, 'limpar', true);
    expect(await genreGoals.mine(userId)).toEqual([]);
    expect(await collectionGoals.mine(userId)).toHaveLength(2);
  });
});
