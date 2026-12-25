import { afterEach, beforeEach, describe, expect, spyOn, test } from "bun:test";
import { InteractionResponseTypes } from "@discordeno/types";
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
    spies = [fake('sendInteractionResponse', undefined), fake('editOriginalInteractionResponse', { id: 5n }), fake('editMessage', { id: 5n }), fake('sendMessage', { id: 6n }), fake('getDmChannel', { id: 99n })];
  });
  afterEach(() => spies.forEach(s => s.mockRestore()));
  const names = () => calls.map(([name]) => name);
  const page = { method: 'editMessageText', platform: 'discord', chatId: '1', messageId: '2', content: 'oi', callbackQueryId: '7:abc:def' } as const;

  test("a turned page answers the click and is edited through it, which is all an ephemeral message allows", async () => {
    await sendDiscordAnswer(page);
    expect(names()).toEqual(['sendInteractionResponse', 'editOriginalInteractionResponse']);
    expect(calls[0]!.slice(1)).toEqual([7n, 'abc:def', { type: InteractionResponseTypes.DeferredUpdateMessage }]);
    expect(calls[1]![1]).toBe('abc:def');
  });

  test("a retry whose click was already answered still edits", async () => {
    fails = ['sendInteractionResponse'];
    expect(await sendDiscordAnswer(page)).toEqual({ messageId: '5' });
    expect(names()).not.toContain('editMessage');
  });

  test("a click that is too old falls back to the message itself", async () => {
    fails = ['sendInteractionResponse', 'editOriginalInteractionResponse'];
    await sendDiscordAnswer(page);
    expect(calls.at(-1)!.slice(0, 3)).toEqual(['editMessage', 1n, 2n]);
  });

  test("a message to a person opens their DM first", async () => {
    await sendDiscordAnswer({ method: 'sendMessage', platform: 'discord', chatId: '42', chatIsUser: true, content: 'oi' });
    expect(calls.map(c => c.slice(0, 2))).toEqual([['getDmChannel', 42n], ['sendMessage', 99n]]);
    calls.length = 0;
    await sendDiscordAnswer({ method: 'sendMessage', platform: 'discord', chatId: '42', content: 'oi' });
    expect(calls.map(c => c.slice(0, 2))).toEqual([['sendMessage', 42n]]);
  });
});
