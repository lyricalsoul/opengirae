import { test, expect, describe, beforeAll, afterAll, spyOn } from "bun:test";
import { sentMessages, bootstrapCommandeerWorkers, fakeCtx, TestFixtures, waitFor } from "@girae/tests";
import { CardsDB } from "@girae/database/cards";
import { UsersDB } from "@girae/database/users";
import { AuctionsDB } from "@girae/database/auctions";
import { DiscotecaDB } from "@girae/database/discoteca";
import { CommandArgumentType } from "@girae/common/commands";
import { parseCommandArguments } from "../../services/commandArguments";
import { executeCommand } from "../../services/commands";

describe("a command always answers", () => {
  const fx = new TestFixtures();
  const platformId = `test-failures-${Date.now()}`;
  const TOO_BIG = '99999999999';

  beforeAll(async () => {
    await bootstrapCommandeerWorkers();
    await fx.user({ displayName: "Test Failures User", platform: 'telegram', platformId });
  });
  afterAll(() => fx.cleanup());

  async function answerTo(name: string, ...args: string[]) {
    sentMessages.length = 0;
    const failure = await executeCommand(fakeCtx({ name, authorId: platformId, platform: 'telegram', chatId: 'chat-failures', args, workflowID: Bun.randomUUIDv7() })).then(() => undefined, e => e);
    await waitFor(() => sentMessages.length >= 1);
    const last = sentMessages.at(-1)!;
    return { text: String(last.text || last.content || last.caption), failure };
  }

  // the database's ids are 32-bit, and refuse a query with anything bigger
  test("an id bigger than any id there is finds nothing, like any other wrong id", async () => {
    const answers: [string, ...string[]][] = [
      ['card', TOO_BIG], ['clc', TOO_BIG], ['wish', TOO_BIG], ['troco', TOO_BIG], ['quero', TOO_BIG], ['quero', '1', TOO_BIG], ['bg', TOO_BIG],
      ['album', TOO_BIG], ['disco', TOO_BIG], ['generos', TOO_BIG], ['profile', TOO_BIG], ['leilao', TOO_BIG], ['leilao', 'lance', TOO_BIG, '5'],
      ['leilao', 'cancelar', TOO_BIG], ['del', TOO_BIG], ['troco', '1', TOO_BIG],
    ];
    for (const [name, ...args] of answers) {
      const { text, failure } = await answerTo(name, ...args);
      expect(failure, `/${name} ${args.join(' ')}`).toBeUndefined();
      expect(text, `/${name} ${args.join(' ')}`).not.toContain('Algo deu errado');
    }
  }, 30000);

  test("searching auctions for a number that's no card id doesn't fail", async () => {
    expect((await AuctionsDB.listActiveAuctions({ query: TOO_BIG })).rows).toEqual([]);
  });

  test("when a command breaks, the player is told, and the job still counts as failed", async () => {
    const broken = spyOn(CardsDB, 'getCardWithDetails').mockRejectedValue(new Error('Failed query: select secret'));
    try {
      const { text, failure } = await answerTo('card', '1');
      expect(text).toContain('Algo deu errado do nosso lado');
      expect(text).not.toContain('secret');
      expect(failure).toBeInstanceOf(Error);
    } finally { broken.mockRestore(); }
  });

  test("a command that breaks after starting its workflow tells the player too", async () => {
    const broken = spyOn(UsersDB, 'getUserByPlatformAccount').mockRejectedValue(new Error('Failed query: select secret'));
    try {
      expect((await answerTo('del', '1')).text).toContain('Algo deu errado do nosso lado');
    } finally { broken.mockRestore(); }
  });
});

test("a wrong id lists the options there are, within what telegram accepts in one message", async () => {
  const genres = Array.from({ length: 300 }, (_, i) => ({ id: i + 1, name: `Gênero de teste número ${i}`, imageUrl: null }));
  const list = spyOn(DiscotecaDB, 'getGenres').mockResolvedValue(genres as never);
  try {
    const result = await parseCommandArguments([{ name: 'genre', type: CommandArgumentType.DISCOTECA_GENRE }], ['999999'], fakeCtx({ name: 'genrealias', authorId: 'x', platform: 'none' }));
    const message = (result as { message: string }).message;
    expect(message).toContain('Gênero de teste número 0');
    expect(message).toContain('e mais 240');
    expect(message.length).toBeLessThan(4096);
  } finally { list.mockRestore(); }
});
