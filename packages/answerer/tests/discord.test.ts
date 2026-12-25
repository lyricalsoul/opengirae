import { afterEach, beforeEach, describe, expect, spyOn, test } from "bun:test";
import { manager, sendDiscordAnswer } from "../platforms/discord";

describe("sendDiscordAnswer", () => {
  const calls: unknown[][] = [];
  let spies: { mockRestore(): void }[] = [];
  let fails: string[] = [];
  beforeEach(() => {
    calls.length = 0;
    fails = [];
    const fake = (name: string, result: unknown) => spyOn(manager as any, name).mockImplementation(async (...args: unknown[]) => {
      calls.push([name, ...args]);
      if (fails.includes(name)) throw new Error(name);
      return result;
    });
    spies = [fake('editOriginalInteractionResponse', { id: 5n }), fake('editMessage', { id: 5n }), fake('sendMessage', { id: 6n }), fake('deleteMessage', undefined), fake('getDmChannel', { id: 99n })];
  });
  afterEach(() => spies.forEach(s => s.mockRestore()));
  const page = { method: 'editMessageText', platform: 'discord', chatId: '1', messageId: '2', content: 'oi', callbackQueryId: '7:abc:def' } as const;

  test("a turned page is edited through the click, which is all an ephemeral message allows", async () => {
    await sendDiscordAnswer(page);
    expect(calls.map(c => c.slice(0, 2))).toEqual([['editOriginalInteractionResponse', 'abc:def']]);
  });

  test("a click that is too old falls back to the message itself", async () => {
    fails = ['editOriginalInteractionResponse'];
    await sendDiscordAnswer(page);
    expect(calls.at(-1)!.slice(0, 3)).toEqual(['editMessage', 1n, 2n]);
  });

  test("a message to a person opens their DM first", async () => {
    await sendDiscordAnswer({ method: 'sendMessage', platform: 'discord', chatId: '42', chatIsUser: true, content: 'oi' });
    expect(calls.map(c => c.slice(0, 2))).toEqual([['getDmChannel', 42n], ['sendMessage', 99n]]);
    calls.length = 0;
    await sendDiscordAnswer({ method: 'deleteMessage', platform: 'discord', chatId: '42', chatIsUser: true, messageId: '6' });
    expect(calls.at(-1)).toEqual(['deleteMessage', 99n, 6n]);
    calls.length = 0;
    await sendDiscordAnswer({ method: 'sendMessage', platform: 'discord', chatId: '42', content: 'oi' });
    expect(calls.map(c => c.slice(0, 2))).toEqual([['sendMessage', 42n]]);
  });
});
