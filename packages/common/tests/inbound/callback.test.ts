import { test, expect, describe, afterAll } from "bun:test";
import { rawClient, resumeQueue, responseQueue, commandQueue } from "../../queue";
import { processCallback } from "../../inbound/callback";
import { processCommand } from "../../inbound/handler";
import type { Message } from "../../commands/types";

const workflowID = () => `wf-callback-${Bun.randomUUIDv7()}`;
const resumesFor = async (id: string) => (await resumeQueue.getJobs()).filter(j => j?.data.workflowID === id).length;
const acksFor = async (id: string) => (await responseQueue.getJobs()).filter(j => j?.data.callbackQueryId === id).length;
const store = async (id: string, multiUse = false) => {
  await rawClient.hSet(`workflow:${id}`, 'confirm', JSON.stringify({ options: [{ id: '0', data: true }], authorIds: ['u'], restricted: 'author', multiUse }));
  await rawClient.expire(`workflow:${id}`, 60);
};
const message = (content: string): Message => ({
  id: 'm', content, platform: 'none', timestamp: new Date(),
  author: { id: `u-${Bun.randomUUIDv7()}`, name: 'Tester', avatarUrl: '' }, chat: { id: 'c', title: '' },
});

// only this file's jobs: the queues are shared with whatever else is running on this machine
afterAll(async () => {
  for (const queue of [resumeQueue, responseQueue, commandQueue]) {
    const mine = (await queue.getJobs()).filter(j => /wf-callback-|"id":"u-/.test(JSON.stringify(j?.data ?? '')));
    await Promise.all(mine.map(j => j.remove().catch(() => undefined)));
  }
});

describe("button clicks", () => {
  test("double-clicking a single-use button resumes the workflow once", async () => {
    const id = workflowID();
    await store(id);
    await Promise.all(Array.from({ length: 5 }, (_, i) => processCallback(`${id}.confirm.0`, 'u', `${id}-${i}`, 'none')));
    expect(await resumesFor(id)).toBe(1);
  });

  test("a runCommand button is acknowledged, so the client stops its spinner", async () => {
    const id = workflowID();
    await processCallback('cmd:daily:', `u-${id}`, id, 'none', 'chat');
    expect(await acksFor(id)).toBe(1);
  });

  test("an option that no longer exists is acknowledged", async () => {
    const id = workflowID();
    await store(id);
    await processCallback(`${id}.confirm.9`, 'u', id, 'none');
    expect(await acksFor(id)).toBe(1);
  });
});

describe("typed messages", () => {
  test("a text reply sent twice at once resumes the workflow once", async () => {
    const id = workflowID();
    const msg = message('resposta');
    await rawClient.set(`pendingText:${msg.chat.id}:${msg.author.id}`, JSON.stringify({ workflowID: id, eventName: 'text' }), { EX: 60 });
    await Promise.all(Array.from({ length: 5 }, () => processCommand(msg)));
    expect(await resumesFor(id)).toBe(1);
  });

  test("a newline right after the command name still runs the command, keeping the text as typed", async () => {
    const msg = message('/addcard\nnome: Fulana\ncategoria: K-POP');
    await processCommand(msg);
    const job = (await commandQueue.getJobs()).find(j => j?.data.message.author.id === msg.author.id);
    expect(job!.data.name).toBe('addcard');
    expect(job!.data.args.join(' ')).toBe('nome: Fulana\ncategoria: K-POP');
  });
});
