import { afterEach, beforeEach, describe, expect, spyOn, test } from "bun:test";
import { isPermanentSendError } from "../error";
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

  const reply = { method: 'editMessageText', platform: 'discord', chatId: '1', messageId: '2', content: 'oi', interactionToken: 'abc' } as const;

  test("an answer that comes after the command's 15 minutes edits the message itself", async () => {
    fails = ['editOriginalInteractionResponse'];
    await sendDiscordAnswer(reply);
    expect(calls.at(-1)!.slice(0, 3)).toEqual(['editMessage', 1n, 2n]);
  });

  test("the new picture takes the place of the old one", async () => {
    const image = spyOn(globalThis, 'fetch').mockImplementation((async () => new Response('x')) as never);
    await sendDiscordAnswer({ ...reply, method: 'editMessageMedia', photoUrl: 'https://x.com/a.jpg' });
    expect(calls.at(-1)![2]).toMatchObject({ attachments: [{ id: 0, filename: 'image.jpg' }] });
    await sendDiscordAnswer(reply);
    expect(calls.at(-1)![2]).toMatchObject({ attachments: [] });
    image.mockRestore();
  });

  test("a video goes as a file, because an embed only shows pictures", async () => {
    const video = spyOn(globalThis, 'fetch').mockImplementation((async () => new Response('x')) as never);
    await sendDiscordAnswer({ ...reply, method: 'editMessageMedia', photoUrl: 'https://x.com/a.mp4', isVideo: true });
    const message = calls.at(-1)![2] as any;
    expect(message.files[0].name).toBe('video.mp4');
    expect(message.embeds[0].image).toBeUndefined();
    video.mockRestore();
  });

  test("a file too big for discord goes as a link", async () => {
    const big = spyOn(globalThis, 'fetch').mockImplementation((async () => ({ ok: true, blob: async () => ({ size: 21 * 1024 * 1024 }) })) as never);
    await sendDiscordAnswer({ ...reply, method: 'editMessageMedia', photoUrl: 'https://x.com/a.mp4', isVideo: true });
    expect(calls.at(-1)![2]).toMatchObject({ content: 'https://x.com/a.mp4', files: undefined });
    big.mockRestore();
  });

  test("more rows of buttons than discord takes are packed together", async () => {
    const rows = Array.from({ length: 7 }, (_, i) => [{ text: `a${i}`, callbackData: `a${i}` }, { text: `b${i}`, callbackData: `b${i}` }]);
    await sendDiscordAnswer({ ...reply, buttons: rows });
    const { components } = calls.at(-1)![2] as any;
    expect(components.map((r: any) => r.components.length)).toEqual([5, 5, 4]);
  });

  test("text over the limit is cut, and telegram's custom emoji becomes a normal one", async () => {
    await sendDiscordAnswer({ ...reply, content: '<tg-emoji emoji-id="1">🌟</tg-emoji>' + 'a'.repeat(5000) });
    const { description } = (calls.at(-1)![2] as any).embeds[0];
    expect(description).toHaveLength(4096);
    expect(description).toStartWith('🌟a');
  });

  test("an error says what discord answered, and one that will not change isn't retried", async () => {
    spies.push(spyOn(manager as any, 'sendMessage').mockImplementation(async () => { throw Object.assign(new Error('Failed to send request to discord.'), { cause: { status: 403, body: '{"code":50007}' } }) }));
    const err = await sendDiscordAnswer({ method: 'sendMessage', platform: 'discord', chatId: '1', content: 'oi' }).catch(e => e);
    expect(err.message).toContain('50007');
    expect(isPermanentSendError(err)).toBe(true);
    expect(isPermanentSendError(Object.assign(new Error(), { cause: { status: 503 } }))).toBe(false);
  });
});
