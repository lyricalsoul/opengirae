import { test, expect, describe, beforeEach, beforeAll, afterAll } from 'bun:test'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { sentMessages, waitFor } from '@girae/tests'
import type { PendingResponse } from '@girae/common/commands/types'
import { rawClient, responseQueue } from '@girae/common/queue'
import { sendTelegramAnswer } from '../platforms/telegram'
import { fileIdKey } from '../platforms/generatedMedia'

const names: string[] = []
let dir: string

// the start of an mp4 with a 1200x800 track
function mp4() {
  const head = Buffer.alloc(300)
  head.write('tkhd', 160)
  head.writeUInt16BE(1200, 240)
  head.writeUInt16BE(800, 244)
  return head
}

async function generated(ext = 'jpg', bytes: Uint8Array = new Uint8Array([1, 2, 3])) {
  const name = `${Bun.randomUUIDv7()}.${ext}`
  names.push(name)
  await Bun.write(join(dir, name), bytes)
  return `https://generator.example.com/results/${name}`
}
const answer = (more: Partial<PendingResponse>) =>
  sendTelegramAnswer({ method: 'sendPhoto', chatId: '1', platform: 'telegram', content: '**oi**', ...more })
const last = () => sentMessages.at(-1)!

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'generated-media-'))
  process.env.GENERATED_MEDIA_DIR = dir
})
afterAll(async () => {
  delete process.env.GENERATED_MEDIA_DIR
  await rm(dir, { recursive: true, force: true })
  await Promise.all(names.map(n => rawClient.del(fileIdKey(n))))
})
beforeEach(() => { sentMessages.length = 0 })

describe('images made by the generator', () => {
  test('are uploaded from the shared volume, with everything else the message needs', async () => {
    const buttons = [[{ text: 'a', callbackData: 'b' }]]
    const { messageId } = (await answer({ photoUrl: await generated(), replyToMessageId: '7', threadId: '9', buttons }))!
    expect(last()).toMatchObject({ method: 'sendPhoto', chatId: '1', messageThreadId: '9', caption: '<strong>oi</strong>', parseMode: 'HTML', id: messageId })
    expect(await (last().photo as Blob).bytes()).toEqual(new Uint8Array([1, 2, 3]))
    expect(JSON.parse(last().replyParameters)).toEqual({ message_id: '7', allow_sending_without_reply: false })
    expect(last().replyMarkup.inline_keyboard).toEqual([[{ text: 'a', callback_data: 'b' }]])
  })

  test('are sent by file id the second time, in a new message or an edit', async () => {
    const photoUrl = await generated()
    const first = (await answer({ photoUrl }))!
    await answer({ photoUrl })
    expect(last().photo).toBe(`photo-${first.messageId}`)

    await answer({ method: 'editMessageMedia', messageId: first.messageId, photoUrl, content: 'página 2' })
    expect(last().media).toMatchObject({ type: 'photo', media: `photo-${first.messageId}`, caption: 'página 2' })
  })

  test('are uploaded on an edit too', async () => {
    const { messageId } = (await answer({ photoUrl: await generated() }))!
    await answer({ method: 'editMessageMedia', messageId, photoUrl: await generated(), content: 'outra' })
    expect(last().method).toBe('editMessageMedia')
    expect(last().media.media).toBeInstanceOf(Blob)
  })

  test('go alone when the text is too long for a caption, and the text follows', async () => {
    await answer({ photoUrl: await generated(), content: 'a'.repeat(1100) })
    expect(sentMessages.map(m => m.method)).toEqual(['sendPhoto', 'sendMessage'])
    expect(sentMessages[0]!.photo).toBeInstanceOf(Blob)
    expect(sentMessages[0]!.caption).toBeUndefined()
  })

  test('that are videos go out as a video', async () => {
    await answer({ method: 'sendVideo', isVideo: true, photoUrl: await generated('mp4') })
    expect(last().method).toBe('sendVideo')
    expect(last().video).toBeInstanceOf(Blob)
  })

  test('that are videos carry their size, or telegram shows the big ones as a square', async () => {
    const { messageId } = (await answer({ method: 'sendVideo', isVideo: true, photoUrl: await generated('mp4', mp4()) }))!
    expect({ ...last() }).toMatchObject({ width: '1200', height: '800' })
    await answer({ method: 'editMessageMedia', isVideo: true, messageId, photoUrl: await generated('mp4', mp4()), content: 'outro' })
    expect(last().media).toMatchObject({ type: 'video', width: 1200, height: 800 })
    await answer({ method: 'sendAnimation', photoUrl: await generated('mp4', mp4()) })
    expect({ ...last() }).toMatchObject({ width: '1200', height: '800' })
  })

  test('are sent by url when the file is not on this server', async () => {
    const photoUrl = 'https://generator.example.com/results/missing.jpg'
    await answer({ photoUrl })
    expect(last().photo).toBe(photoUrl)
  })

  test('forget a file id telegram refuses, so the retry uploads the file', async () => {
    const photoUrl = await generated()
    const key = fileIdKey(photoUrl.split('/').pop()!)
    await rawClient.set(key, 'stale')
    const realFetch = fetch
    globalThis.fetch = (async () => Response.json({ ok: false, error_code: 400, description: 'wrong file identifier/HTTP URL specified' })) as unknown as typeof fetch
    let threw: any
    try { await answer({ photoUrl }) } catch (e) { threw = e } finally { globalThis.fetch = realFetch }
    expect(threw?.message).toContain('wrong file identifier')
    expect(await rawClient.get(key)).toBeNull()
  })

  test('fall back to the text once telegram refuses the image for good', async () => {
    await import('../index') // starts the worker
    const realFetch = fetch
    let tries = 0
    globalThis.fetch = (async (input: any, init?: any) => {
      if (!String(input).endsWith('/sendPhoto')) return realFetch(input, init)
      tries++
      return Response.json({ ok: false, error_code: 400, description: 'Bad Request: failed to get HTTP URL content' })
    }) as unknown as typeof fetch
    try {
      const data: PendingResponse = { method: 'sendPhoto', chatId: '1', platform: 'telegram', content: 'só o texto', photoUrl: 'https://generator.example.com/results/missing.jpg' }
      await responseQueue.add('sendMessage', data, { attempts: 2, backoff: 10 })
      await waitFor(() => sentMessages.some(m => m.method === 'sendMessage' && m.text === 'só o texto'))
      expect(tries).toBe(2)
    } finally {
      globalThis.fetch = realFetch
    }
  })

  test('other images still go by url', async () => {
    await answer({ photoUrl: 'https://cdn.example.com/cards/a.webp' })
    expect(last().photo).toBe('https://cdn.example.com/cards/a.webp')
  })
})
