import { test, expect, describe, beforeEach, afterEach, afterAll } from "bun:test";
import { TestFixtures } from "@girae/tests";
import { UsersDB, type Platform } from "@girae/database/users";
import { rawClient, resumeQueue, responseQueue, quickViewQueue, pageQueue, commandQueue } from "../../queue";
import { processCallback } from "../../inbound/callback";
import { processCommand } from "../../inbound/handler";

const QUEUES = [resumeQueue, responseQueue, quickViewQueue, pageQueue, commandQueue];
const jobsWith = async (queue: (typeof QUEUES)[number], mark: string) => (await queue.getJobs()).filter(j => JSON.stringify(j?.data ?? '').includes(mark));

describe("a banned player's clicks", () => {
  let fx: TestFixtures;
  let mark: string, id: number, who: string;
  const marks: string[] = [];

  beforeEach(async () => {
    fx = new TestFixtures();
    mark = `banclick-${Bun.randomUUIDv7()}`;
    marks.push(mark);
    ({ id, platformId: who } = await fx.user({ displayName: "Test Banned Click", platform: 'telegram', platformId: `u-${mark}` }));
    await UsersDB.setBanned(id, true);
  });
  afterEach(() => fx.cleanup());
  afterAll(async () => {
    for (const queue of QUEUES) for (const m of marks) await Promise.all((await jobsWith(queue, m)).map(j => j.remove().catch(() => undefined)));
  });

  const click = (data: string, platform: Platform = 'telegram', clicker = who) => processCallback(data, clicker, `cb-${mark}`, platform, `chat-${mark}`, '1', 'Tester');
  const answer = async () => (await jobsWith(responseQueue, `cb-${mark}`))[0]?.data.content;
  const prompt = async (restricted: 'author' | 'none' = 'author') => {
    await rawClient.hSet(`workflow:wf-${mark}`, 'confirm', JSON.stringify({ options: [{ id: '0', data: true }], authorIds: [who], restricted, multiUse: false }));
    await rawClient.expire(`workflow:wf-${mark}`, 60);
    return `wf-${mark}.confirm.0`;
  };

  test("a quick view doesn't run", async () => {
    await click(`qv:equip:${mark}`);
    expect(await jobsWith(quickViewQueue, mark)).toHaveLength(0);
    expect(await answer()).toContain('banido');
  });

  test("a page doesn't run", async () => {
    await click(`pg:prestige:0:${who}:${mark}`);
    expect(await jobsWith(pageQueue, mark)).toHaveLength(0);
    expect(await answer()).toContain('banido');
  });

  for (const restricted of ['author', 'none'] as const) {
    test(`a prompt (${restricted}) isn't answered, and stays for when they are unbanned`, async () => {
      const data = await prompt(restricted);
      await click(data);
      expect(await jobsWith(resumeQueue, mark)).toHaveLength(0);
      expect(await answer()).toContain('banido');

      await UsersDB.setBanned(id, false);
      await click(data);
      expect(await jobsWith(resumeQueue, mark)).toHaveLength(1);
    });
  }

  test("five clicks at once all get refused", async () => {
    const data = await prompt();
    await Promise.all(Array.from({ length: 5 }, () => click(data)));
    expect(await jobsWith(resumeQueue, mark)).toHaveLength(0);
  });

  test("the staff's message replaces the sentence, cut to what an alert holds", async () => {
    await UsersDB.setBanned(id, true, 'Conta falsa. '.repeat(40));
    await click(`qv:equip:${mark}`);
    const text = await answer();
    expect(text).toStartWith('Conta falsa.');
    expect(text.length).toBeLessThanOrEqual(200);
  });

  test("is told in their language", async () => {
    await UsersDB.setLanguage(id, 'en');
    await click(`qv:equip:${mark}`);
    expect(await answer()).toContain("banned");
  });

  test("works the same on discord", async () => {
    const dc = await fx.user({ displayName: "Test Banned Discord", platform: 'discord', platformId: `d-${mark}` });
    await UsersDB.setBanned(dc.id, true);
    await click(`qv:equip:${mark}`, 'discord', dc.platformId);
    expect(await jobsWith(quickViewQueue, mark)).toHaveLength(0);
  });

  test("the same id on the other platform is someone else", async () => {
    await click(`qv:equip:${mark}`, 'discord');
    expect(await jobsWith(quickViewQueue, mark)).toHaveLength(1);
  });

  test("a command button still goes to the command, which does the refusing", async () => {
    await click('cmd:daily:');
    expect(await jobsWith(commandQueue, mark)).toHaveLength(1);
  });

  test("what they type for a waiting prompt isn't taken", async () => {
    const chat = `chat-${mark}`, key = `pendingText:${chat}:${who}`;
    await rawClient.set(key, JSON.stringify({ workflowID: `wf-${mark}`, eventName: 'text' }), { EX: 60 });
    await processCommand({ id: 'm', content: 'resposta', platform: 'telegram', timestamp: new Date(), author: { id: who, name: 'Tester', avatarUrl: '' }, chat: { id: chat, title: '' } });
    expect(await jobsWith(resumeQueue, mark)).toHaveLength(0);
    expect(await rawClient.exists(key)).toBe(1);
    await rawClient.del(key);
  });
});
