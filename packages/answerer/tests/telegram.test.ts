import { test, expect, describe, beforeEach } from "bun:test";
import { sentMessages } from "@girae/tests";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const { isRetriableAsVideo, sendTelegramAnswer } = await import("../platforms/telegram");
const { TelegramClient } = await import("telegramsjs");

describe("isRetriableAsVideo", () => {
  test("matches Telegram's 'failed to get HTTP URL content' (seen on the first sendAnimation attempt against a just-uploaded file)", () => {
    expect(isRetriableAsVideo(new Error("Bad Request: failed to get HTTP URL content"))).toBe(true);
  });

  test("matches Telegram's 'wrong type of the web page content' (a real video with sound rejected by sendAnimation)", () => {
    expect(isRetriableAsVideo(new Error("Bad Request: wrong type of the web page content"))).toBe(true);
  });

  test("does not match an unrelated error", () => {
    expect(isRetriableAsVideo(new Error("Bad Request: chat not found"))).toBe(false);
  });

  test("does not throw on a missing/malformed error", () => {
    expect(isRetriableAsVideo(undefined)).toBe(false);
    expect(isRetriableAsVideo({})).toBe(false);
  });
});

describe("sendTelegramAnswer sendAudio branches", () => {
  beforeEach(() => { sentMessages.length = 0; });

  // answers every request that isn't for telegram
  async function withDownloads(download: () => Response, run: () => Promise<unknown>) {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async (input: any, init?: any) =>
      String(input).startsWith('https://api.telegram.org/') ? originalFetch(input, init) : download()) as unknown as typeof fetch;
    try { await run(); } finally { globalThis.fetch = originalFetch; }
  }

  test("audioFileId present: sends the file_id directly, downloading nothing", async () => {
    await withDownloads(() => { throw new Error("must not download when a file_id is cached"); }, () => sendTelegramAnswer({
      method: 'sendAudio', chatId: '1', platform: 'telegram', replyToMessageId: '7', threadId: '9',
      audioFileId: 'CACHED_FILE_ID', audio: { entryId: 1, performer: 'Artist', title: 'Track', thumbnailUrl: 'https://cdn.example.com/cover.jpg' },
    } as any));
    const last = sentMessages[sentMessages.length - 1]!;
    expect(last).toMatchObject({
      method: 'sendAudio', audio: 'CACHED_FILE_ID', performer: 'Artist', title: 'Track', messageThreadId: '9',
      replyParameters: { message_id: '7', allow_sending_without_reply: false },
    });
  });

  test("a cover that can't be downloaded doesn't hold the song back", async () => {
    await withDownloads(() => new Response('gone', { status: 404 }), async () => {
      const dir = await mkdtemp(join(tmpdir(), 'answerer-cover-'));
      const prevScratch = process.env.SCRATCH_DIR;
      process.env.SCRATCH_DIR = dir;
      try {
        await Bun.write(join(dir, 'preview.m4a'), new Uint8Array([1]));
        await sendTelegramAnswer({
          method: 'sendAudio', chatId: '1', platform: 'telegram', audioUrl: 'file://scratch/preview.m4a',
          audio: { entryId: 1, performer: 'Artist', title: 'Track', thumbnailUrl: 'https://cdn.example.com/cover.jpg' },
        } as any);
      } finally {
        process.env.SCRATCH_DIR = prevScratch;
        await rm(dir, { recursive: true, force: true });
      }
    });
    const last = sentMessages[sentMessages.length - 1]!;
    expect(last.method).toBe('sendAudio');
    expect(last.thumbnail).toBeUndefined();
  });

  // the fake telegram never touches the network, so a runtime that can't finish an upload goes unnoticed without this
  test("the whole upload arrives over a real connection", async () => {
    const song = new Uint8Array(900_000).fill(7);
    let form: FormData | undefined;
    using server = Bun.serve({
      port: 0,
      async fetch(req) {
        const { pathname } = new URL(req.url);
        if (pathname === '/song.m4a') return new Response(song);
        if (pathname === '/cover.jpg') return new Response(new Uint8Array([1, 2, 3]));
        form = await req.formData() as any;
        return Response.json({ ok: true, result: { message_id: 55, audio: { file_id: 'ID', file_unique_id: 'UNIQUE' } } });
      },
    });
    const originalFetch = globalThis.fetch;
    globalThis.fetch = ((input: any, init?: any) =>
      originalFetch(String(input).replace('https://api.telegram.org/', server.url.href), init)) as unknown as typeof fetch;
    let result: unknown;
    try {
      result = await sendTelegramAnswer({
        method: 'sendAudio', chatId: '1', platform: 'telegram', content: '**oi**', replyToMessageId: '7',
        audioUrl: `${server.url.href}song.m4a`, buttons: [[{ text: 'a', callbackData: 'b' }]],
        audio: { entryId: 1, performer: 'Artist', title: 'Track', thumbnailUrl: `${server.url.href}cover.jpg` },
      } as any);
    } finally {
      globalThis.fetch = originalFetch;
    }
    expect(result).toEqual({ messageId: '55', telegramFileId: 'ID', telegramFileUniqueId: 'UNIQUE' });
    expect((form!.get('audio') as unknown as Blob).size).toBe(song.length);
    expect(form!.get('thumbnail')).toBe('attach://cover');
    expect((form!.get('cover') as unknown as Blob).size).toBe(3);
    expect(form!.get('caption')).toBe('<strong>oi</strong>');
    expect(JSON.parse(form!.get('reply_parameters') as string).message_id).toBe('7');
    expect(JSON.parse(form!.get('reply_markup') as string).inline_keyboard).toEqual([[{ text: 'a', callback_data: 'b' }]]);
  }, 10_000);

  test("file://scratch ref: reads the local file and uploads it, no network fetch", async () => {
    const dir = await mkdtemp(join(tmpdir(), 'answerer-scratch-test-'));
    const prevScratch = process.env.SCRATCH_DIR;
    process.env.SCRATCH_DIR = dir;
    try {
      await Bun.write(join(dir, 'preview.m4a'), new Uint8Array([1, 2, 3]));
      await sendTelegramAnswer({
        method: 'sendAudio', chatId: '1', platform: 'telegram',
        audioUrl: 'file://scratch/preview.m4a', audio: { entryId: 1, performer: 'Artist', title: 'Track' },
      } as any);
      const last = sentMessages[sentMessages.length - 1]!;
      expect(last.method).toBe('sendAudio');
      expect(await (last.audio as Blob).bytes()).toEqual(new Uint8Array([1, 2, 3]));
    } finally {
      process.env.SCRATCH_DIR = prevScratch;
      await rm(dir, { recursive: true, force: true });
    }
  });

  test("https url (legacy fallback): downloads the bytes and uploads them", async () => {
    await withDownloads(() => new Response(new Uint8Array([9])), () => sendTelegramAnswer({
      method: 'sendAudio', chatId: '1', platform: 'telegram',
      audioUrl: 'https://cdn.example.com/a.m4a', audio: { entryId: 1, performer: 'Artist', title: 'Track' },
    } as any));
    const last = sentMessages[sentMessages.length - 1]!;
    expect(last.method).toBe('sendAudio');
    expect(await (last.audio as Blob).bytes()).toEqual(new Uint8Array([9]));
  });

  test("file://scratch ref, file missing entirely: falls back to sendMessage instead of throwing", async () => {
    const dir = await mkdtemp(join(tmpdir(), 'answerer-scratch-missing-'));
    const prevScratch = process.env.SCRATCH_DIR;
    process.env.SCRATCH_DIR = dir;
    try {
      await sendTelegramAnswer({
        method: 'sendAudio', chatId: '1', platform: 'telegram', content: 'fallback text',
        audioUrl: 'file://scratch/missing.m4a', audio: { entryId: 1, performer: 'Artist', title: 'Track' },
      } as any);
    } finally {
      process.env.SCRATCH_DIR = prevScratch;
      await rm(dir, { recursive: true, force: true });
    }
    const last = sentMessages[sentMessages.length - 1]!;
    expect(last.method).toBe('sendMessage');
  });

  test("file://scratch ref, file present but empty: falls back to sendMessage instead of sending a 0-byte audio", async () => {
    const dir = await mkdtemp(join(tmpdir(), 'answerer-scratch-empty-'));
    const prevScratch = process.env.SCRATCH_DIR;
    process.env.SCRATCH_DIR = dir;
    try {
      await Bun.write(join(dir, 'empty.m4a'), new Uint8Array(0));
      await sendTelegramAnswer({
        method: 'sendAudio', chatId: '1', platform: 'telegram', content: 'fallback text',
        audioUrl: 'file://scratch/empty.m4a', audio: { entryId: 1, performer: 'Artist', title: 'Track' },
      } as any);
    } finally {
      process.env.SCRATCH_DIR = prevScratch;
      await rm(dir, { recursive: true, force: true });
    }
    const last = sentMessages[sentMessages.length - 1]!;
    expect(last.method).toBe('sendMessage');
  });
});

describe("sendTelegramAnswer editMessageText fallback", () => {
  beforeEach(() => { sentMessages.length = 0; });

  test("target message has no text (only media/caption): retries as editMessageCaption", async () => {
    const photo = await sendTelegramAnswer({ method: 'sendPhoto', chatId: '1', platform: 'telegram', photoUrl: 'https://cdn.example.com/a.png', content: 'old caption' });
    await sendTelegramAnswer({
      method: 'editMessageText', chatId: '1', messageId: photo!.messageId, platform: 'telegram', content: 'new caption text',
    });
    const last = sentMessages[sentMessages.length - 1]!;
    expect(last.method).toBe('editMessageCaption');
    expect(last.caption).toBe('new caption text');
  });

  test("an unrelated editMessageText error is not swallowed into the fallback", async () => {
    const original = TelegramClient.prototype.editMessageText;
    TelegramClient.prototype.editMessageText = async function () {
      throw new Error("Bad Request: chat not found");
    };
    try {
      await expect(sendTelegramAnswer({
        method: 'editMessageText', chatId: '1', messageId: '42', platform: 'telegram', content: 'new text',
      } as any)).rejects.toThrow("chat not found");
    } finally {
      TelegramClient.prototype.editMessageText = original;
    }
  });
});

describe("sendTelegramAnswer sendPhoto caption cap", () => {
  beforeEach(() => { sentMessages.length = 0; });

  test("a caption over 1024 chars goes out as a bare photo plus a text message instead of a doomed sendPhoto", async () => {
    const content = 'x'.repeat(1500);
    await sendTelegramAnswer({ method: 'sendPhoto', chatId: '1', platform: 'telegram', content, photoUrl: 'https://example.com/a.jpg' } as any);

    expect(sentMessages.map(m => m.method)).toEqual(['sendPhoto', 'sendMessage']);
    expect(sentMessages[0]!.caption).toBeUndefined();
    expect(sentMessages[1]!.text).toContain('x'.repeat(1500));
  });

  // a 10-card /wish is about 450 visible characters, but over 1024 with its tags
  test("only the visible text counts towards the cap, so a formatted list stays on the photo", async () => {
    sentMessages.length = 0;
    const line = '🥇 `21809`. **Kwon Tae-Young & Cia** — _Solistas de K-Pop_ `1x`';
    await sendTelegramAnswer({ method: 'sendPhoto', chatId: '1', platform: 'telegram', photoUrl: 'https://cdn.example.com/a.png', content: Array(14).fill(line).join('\n') } as any);
    expect(sentMessages.map(m => m.method)).toEqual(['sendPhoto']);
    expect((sentMessages[0]!.caption as string).length).toBeGreaterThan(1024);
  });

  test("a short caption still rides on the photo", async () => {
    await sendTelegramAnswer({ method: 'sendPhoto', chatId: '1', platform: 'telegram', content: 'oi', photoUrl: 'https://example.com/a.jpg' } as any);
    expect(sentMessages.map(m => m.method)).toEqual(['sendPhoto']);
    expect(sentMessages[0]!.caption).toBe('oi');
  });
});
