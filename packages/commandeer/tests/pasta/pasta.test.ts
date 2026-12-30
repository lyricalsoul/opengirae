import { afterAll, beforeAll, describe, expect, spyOn, test } from "bun:test";
import { DBOS } from "@dbos-inc/dbos-sdk";
import { eq, inArray, sql } from "drizzle-orm";
import { bootstrapCommandeerWorkers, fakeCtx, sentMessages, TestFixtures } from "@girae/tests";
import { discordResponseQueue } from "@girae/common/queue";
import { db } from "@girae/database/index";
import { FoldersDB } from "@girae/database/folders";
import { MAX_FOLDERS } from "@girae/database/folderRules";
import { discotecaEntries } from "@girae/database/schemas/discoteca";
import { folders } from "@girae/database/schemas/folders";
import { UsersDB } from "@girae/database/users";
import { users } from "@girae/database/schemas/users";
import PastaCommand from "../../commands/cards/pasta";
import { splitFolder } from "../../services/folders";
import { executeCommand } from "../../services/commands";
import { replyUsage } from "../../services/commandText";

describe("/pasta", () => {
  const fx = new TestFixtures();
  const stamp = Date.now();
  const [ana, bia] = [`test-pasta-ana-${stamp}`, `test-pasta-bia-${stamp}`];
  let anaId: number, biaId: number, cardIds: number[], entryId: number;
  const cardName = (i: number) => `Pasta Card ${i} ${stamp}`;

  beforeAll(async () => {
    await bootstrapCommandeerWorkers();
    anaId = (await fx.user({ displayName: "Ana *", platform: 'telegram', platformId: ana })).id;
    biaId = (await fx.user({ displayName: "Bia", platform: 'telegram', platformId: bia })).id;
    for (const id of [anaId, biaId]) await UsersDB.setSupportChannelJoined(id, true);
    const categoryId = (await fx.category({ name: `Test Pasta ${stamp}` })).id;
    const subcategoryId = (await fx.subcategory({ categoryId, name: "Test Pasta Sub" })).id;
    cardIds = [];
    for (let i = 0; i < 12; i++) cardIds.push((await fx.card({ name: cardName(i), subcategoryId })).id);
    entryId = (await fx.discotecaEntry({ name: `Pasta Entry ${stamp}`, type: 'album' })).id;
    fx.onCleanup(async () => { await db.delete(folders).where(inArray(folders.userId, [anaId, biaId])); });
  });
  afterAll(() => fx.cleanup());

  // what telegram got, back in the bot's markdown
  const last = () => String(sentMessages.at(-1)!.text ?? (sentMessages.at(-1) as any).caption)
    .replace(/<\/?strong>/g, '**').replace(/<\/?code>/g, '`').replace(/<\/?em>/g, '_');
  // through the same door as a real message
  const send = async (text: string, authorId = ana, replyToAuthorId?: string) => {
    await executeCommand(fakeCtx({ name: 'pasta', authorId, authorName: authorId === ana ? 'Ana *' : 'Bia', locale: 'pt', platform: 'telegram', args: text ? text.split(' ') : [], replyToAuthorId }));
    return last();
  };
  const ids = async (id: number) => FoldersDB.getItemIds(id);
  const idOf = async (name: string, userId = anaId) => (await FoldersDB.list(userId)).find(f => f.name === name)!.id;

  test("also answers to /lista", () => expect(PastaCommand.info.aliases).toContain('lista'));

  test("starts empty, and says how to begin", async () => {
    expect(await send('')).toContain('ainda não tem pastas. Crie uma');
    expect(await send('', bia, ana)).toContain('ainda não tem pastas.');
  });

  test("creates with a name that has spaces, and refuses the ones that can't work", async () => {
    expect(await send('criar Teste de numero 2')).toContain(`com o ID \`${await idOf('Teste de numero 2')}\``);
    expect(await send('create gostosos')).toContain('**gostosos** criada');
    expect(await send('criar Gostosos')).toContain('já tem uma pasta chamada');
    expect(await send('criar add')).toContain('não pode ser só números');
    expect(await send('criar 123')).toContain('não pode ser só números');
    expect(await send(`criar ${'x'.repeat(41)}`)).toContain('até 40 caracteres');
    expect(await FoldersDB.list(anaId)).toHaveLength(2);
  });

  test("adds by name or by ids, in a pasta whose name ends in a number", async () => {
    const id = await idOf('Teste de numero 2');
    expect(await send(`add teste de número 2 ${cardIds[0]} ${cardIds[1]}`)).toContain('Adicionados');
    expect(await ids(id)).toEqual([cardIds[0]!, cardIds[1]!]);
    expect(await send(`add ${id} ${cardIds[1]} ${cardIds[2]}`)).toContain('Já estavam na pasta');
    expect(await send(`add gostosos ${cardName(3)}`)).toContain(`**${cardName(3)}** entrou na pasta **gostosos**`);
    expect(await send(`add gostosos ${cardIds[3]}`)).toContain('já está na pasta');
    expect(await send(`add gostosos ${cardIds[4]} 2147483000`)).toContain('IDs: `2147483000`. Nada foi adicionado');
    expect(await ids(await idOf('gostosos'))).toEqual([cardIds[3]!]);
    expect(await send('add gostosos')).toContain('o que vai entrar na pasta');
    expect(await send('add bonitos 1')).toContain('Não encontrei uma pasta sua');
  });

  test("takes out", async () => {
    expect(await send(`tirar Teste de numero 2 ${cardIds[2]}`)).toContain(`**${cardName(2)}** saiu`);
    expect(await send(`tirar Teste de numero 2 ${cardIds[2]}`)).toContain('Nenhum desses cards');
    expect(await send(`tirar Teste de numero 2 ${cardIds[0]} ${cardIds[1]}`)).toContain('Removidos');
  });

  test("shows the owner under the title, the text with its markdown, and pages", async () => {
    const id = await idOf('gostosos');
    await send(`add ${id} ${cardIds.join(' ')}`);
    expect(await send('texto gostosos os meus,\n**em ordem** <b>')).toContain('**em ordem** &lt;b&gt;');
    await db.update(users).set({ displayName: 'Ana *' }).where(eq(users.id, anaId));
    const shown = await send('GOSTOSOS');
    expect(shown).toContain(`📁 \`${id}\`. **gostosos**\n👤 Ana *\n\nos meus,\n**em ordem** &lt;b&gt;\n\n🎲 \`12\` cards na pasta.`);
    expect(shown).toMatch(/📃 \D*1\D*2/);
    expect(shown).toContain('/pasta add');
    expect(shown).not.toContain('0x');

    const second = await PastaCommand.pastaPage(String(id), 1, bia, 'telegram');
    expect(second!.hasNext).toBe(false);
    // only the owner is told how to add
    expect(second!.content).not.toContain('/pasta add');
    expect(await send('texto gostosos')).toContain('ficou sem texto');
    // typed in telegram, the marks only come in the formatting
    const formatted = fakeCtx({ name: 'pasta', authorId: ana, locale: 'pt', platform: 'telegram', args: 'texto gostosos os melhores'.split(' ') });
    await executeCommand({ ...formatted, message: { ...formatted.message, formatted: '/pasta texto gostosos os **melhores**' } });
    expect((await FoldersDB.get(id))!.text).toBe('os **melhores**');
    await send('texto gostosos');
    expect(await send(`texto gostosos ${'x'.repeat(201)}`)).toContain('o seu tem 201');
  });

  test("someone else can see it by id or by replying, but not change it", async () => {
    const id = await idOf('gostosos');
    expect(await send(String(id), bia)).toContain('**gostosos**');
    expect(await send('gostosos', bia, ana)).toContain('**gostosos**');
    expect(await send('', bia, ana)).toContain('Pastas de Ana');
    expect(await send('gostosos', bia)).toContain('Não encontrei uma pasta sua');
    expect(await send(`tirar ${id} ${cardIds[0]}`, bia)).toContain('Só quem criou');

    await db.update(users).set({ privacyMode: true }).where(eq(users.id, anaId));
    expect(await send(String(id), bia)).toContain('modo privado');
    expect(await send('', bia, ana)).toContain('modo privado');
    expect(await PastaCommand.pastaPage(String(id), 0, bia, 'telegram')).toBeNull();
    expect(await send(String(id))).toContain('**gostosos**');
    await db.update(users).set({ privacyMode: false }).where(eq(users.id, anaId));
  });

  test("a discoteca pasta reads the ids as albums and singles", async () => {
    await send('criar pra chorar', bia);
    const id = await idOf('pra chorar', biaId);
    await FoldersDB.update(biaId, id, { kind: 'discoteca' });
    await send(`add pra chorar ${entryId}`, bia);
    expect(await ids(id)).toEqual([entryId]);
    expect(await send('pra chorar', bia)).toMatch(/💽 `\d+`\. \*\*Pasta Entry/);
    expect(await send('', bia)).toContain('1 item da Discoteca');
  });

  test("part of the name is enough, unless it fits more than one", async () => {
    for (const name of ['Personagens de anime', 'Meus personagens tristes']) await send(`criar ${name}`);
    const anime = await idOf('Personagens de anime');
    expect(await send('personagens de')).toContain(`\`${anime}\`. **Personagens de anime**`);
    expect(await send('triste')).toContain('**Meus personagens tristes**');
    const both = await send('personagens');
    expect(both).toContain('**2** resultados');
    expect(both).not.toContain('📃');
    expect(both).toContain('**Personagens de anime**');
    expect(both).toContain('**Meus personagens tristes**');
    expect(await send('sonagens')).toContain('Não encontrei');

    expect(await send(`add personagens de ${cardIds[0]}`)).toContain('na pasta **Personagens de anime**');
    expect(await send(`add personagens ${cardIds[1]}`)).toContain('**2** resultados');
    expect(await ids(anime)).toEqual([cardIds[0]!]);
  });

  test("many matches come in pages, like the ones of /card", async () => {
    const made = await db.insert(folders).values(Array.from({ length: 12 }, (_, i) => ({ userId: anaId, name: `Vila ${i}x` }))).returning();
    const first = await send('vila');
    expect(first).toContain('**12** resultados');
    expect(first.match(/\*\*Vila/g)).toHaveLength(10);
    expect(first).toMatch(/📃 \D*1\D*2/);
    expect(JSON.stringify(sentMessages.at(-1))).toContain('➡️');
    const second = await PastaCommand.matchesPage(`${anaId}:vila`, 1, ana, 'telegram');
    expect(second!.content.match(/\*\*Vila/g)).toHaveLength(2);
    expect(second!.hasNext).toBe(false);
    expect(await send(`add vila ${cardIds[0]}`)).toContain('**12** resultados');

    await db.update(users).set({ privacyMode: true }).where(eq(users.id, anaId));
    expect(await PastaCommand.matchesPage(`${anaId}:vila`, 1, bia, 'telegram')).toBeNull();
    await db.update(users).set({ privacyMode: false }).where(eq(users.id, anaId));

    // what was typed goes in the arrows, where telegram has little room. without arrows, all of them show
    const long = 'uma vila bem longe daqui';
    await db.update(folders).set({ name: sql`${long} || ' ' || ${folders.id}` }).where(inArray(folders.id, made.map(f => f.id)));
    expect((await send(long)).match(/\*\*uma vila/g)).toHaveLength(12);
    await db.delete(folders).where(inArray(folders.id, made.map(f => f.id)));
  });

  test("a page too long for a picture takes it off all of them", async () => {
    const made = await FoldersDB.create(biaId, { name: 'grande', kind: 'discoteca' });
    if (!made.ok) throw new Error(made.reason);
    const entries: number[] = [];
    for (let i = 0; i < 20; i++) entries.push((await fx.discotecaEntry({ name: i < 10 ? `A${i}` : 'x'.repeat(120), type: 'album' })).id);
    await db.update(discotecaEntries).set({ artworkUrl: 'https://example.com/a.jpg' }).where(inArray(discotecaEntries.id, entries));
    await FoldersDB.addItems(biaId, made.folder.id, entries);
    const asked = spyOn(globalThis, 'fetch').mockImplementation((async () => new Response('', { status: 500 })) as any);
    const before = process.env.DITTO_URL;
    process.env.DITTO_URL = 'http://ditto.invalid';
    try {
      await PastaCommand.pastaPage(String(made.folder.id), 0, bia, 'telegram');
      expect(asked.mock.calls.filter(([url]) => String(url).startsWith('http://ditto.invalid'))).toHaveLength(0);
    } finally {
      asked.mockRestore();
      if (before === undefined) delete process.env.DITTO_URL; else process.env.DITTO_URL = before;
      await db.delete(folders).where(eq(folders.id, made.folder.id));
    }
  });

  test("on discord the answer goes over the question, which stays after a yes", async () => {
    const discordId = `test-pasta-discord-${stamp}`;
    const { id: userId } = await fx.user({ displayName: "Dora", platform: 'discord', platformId: discordId });
    fx.onCleanup(async () => { await db.delete(folders).where(eq(folders.userId, userId)); });
    await FoldersDB.create(userId, { name: 'fora' });
    const methods: string[] = [];
    const add = spyOn(discordResponseQueue, 'add').mockImplementation(async (_name: string, job: any) => {
      methods.push(job.method);
      return { id: '1', data: job, waitUntilFinished: async () => ({ messageId: 'question' }) } as any;
    });
    try {
      const workflowID = Bun.randomUUIDv7();
      const handle = await DBOS.startWorkflow(PastaCommand, { workflowID }).delete(fakeCtx({ name: 'pasta', authorId: discordId, platform: 'discord', workflowID, args: ['fora'] }));
      await DBOS.send(workflowID, { value: true, messageId: 'question' }, 'pasta:delete');
      await handle.getResult();
    } finally {
      add.mockRestore();
    }
    expect(methods).not.toContain('deleteMessage');
    expect(await FoldersDB.list(userId)).toEqual([]);
  });

  test("deletes only after a yes", async () => {
    const id = await idOf('Teste de numero 2');
    const run = async (answer: boolean) => {
      const workflowID = Bun.randomUUIDv7();
      const handle = await DBOS.startWorkflow(PastaCommand, { workflowID }).delete(fakeCtx({ name: 'pasta', authorId: ana, platform: 'telegram', workflowID, args: ['Teste', 'de', 'numero', '2'] }));
      await DBOS.send(workflowID, { value: answer }, 'pasta:delete');
      await handle.getResult();
    };
    await run(false);
    expect(await FoldersDB.get(id)).toBeDefined();
    await run(true);
    expect(await FoldersDB.get(id)).toBeUndefined();
    expect(last()).toContain('foi apagada');
  });

  test("used the wrong way, it links to its place on the commands page", async () => {
    const button = () => JSON.stringify(sentMessages.at(-1));
    await send('criar');
    expect(last()).toContain('Uso: `/pasta [id ou nome da pasta]`');
    expect(button()).toContain('Como usar /pasta');
    expect(button()).toContain('"https://girae.io/commands#pasta"');
    await replyUsage(fakeCtx({ name: 'folder', authorId: ana, locale: 'en', platform: 'telegram', args: [] }), PastaCommand.info);
    expect(button()).toContain('"https://girae.io/en/commands#pasta"');
    // staff commands aren't on that page
    await replyUsage(fakeCtx({ name: 'delbg', authorId: ana, locale: 'pt', platform: 'telegram', args: [] }), { name: 'delbg', usage: '/delbg <ID do item>' });
    expect(last()).toContain('/delbg');
    expect(button()).not.toContain('girae.io');
  });

  test("the limit is explained", async () => {
    const have = (await FoldersDB.list(biaId)).length;
    await db.insert(folders).values(Array.from({ length: MAX_FOLDERS - have }, (_, i) => ({ userId: biaId, name: `cheia ${i}x` })));
    expect(await send('criar mais uma', bia)).toContain('Você já tem 20 pastas');
  });

  test("the longest name wins, and an id is only read when no name fits", () => {
    const list = [{ id: 1, name: 'Teste' }, { id: 2, name: 'Teste de numero 2' }, { id: 7, name: '2 coisas' }];
    const split = (raw: string) => { const { folder, id, rest } = splitFolder(raw, list); return [folder?.id, id, rest]; };
    expect(split('teste  de numero 2 15 16')).toEqual([2, undefined, '15 16']);
    expect(split('teste de numero 15')).toEqual([1, undefined, 'de numero 15']);
    expect(split('2 coisas 9')).toEqual([7, undefined, '9']);
    expect(split('2 9')).toEqual([2, 2, '9']);
    expect(split('99 9')).toEqual([undefined, 99, '9']);
    expect(split('testes')).toEqual([undefined, undefined, 'testes']);
    expect(split('coi 9')).toEqual([7, undefined, '9']);
    expect(split('')).toEqual([undefined, undefined, '']);
    // a card's id isn't the start of a number in the name
    const vilas = [{ id: 1, name: 'Vila linda 10' }, { id: 2, name: 'Vila feia 20' }];
    expect(splitFolder('vila linda 1', vilas)).toMatchObject({ folder: { id: 1 }, rest: '1' });
    expect(splitFolder('linda 10 1', vilas)).toMatchObject({ folder: { id: 1 }, rest: '1' });
    // with nothing expected after the name, all of it has to fit
    expect(splitFolder('teste antigo', list, true).folder).toBeUndefined();
    expect(splitFolder('teste de num', list, true).folder?.id).toBe(2);
  });
});
