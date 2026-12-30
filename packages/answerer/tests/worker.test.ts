import { afterAll, afterEach, beforeEach, expect, test } from 'bun:test'
import { discordResponseQueue, responseQueue } from '@girae/common/queue'
import { responseJobOptions } from '@girae/common/dbos/messaging'
import type { PendingResponse } from '@girae/common/commands/types'
import { waitFor } from '@girae/tests'
import { manager } from '../platforms/discord'
import { pause, pausedUntil } from '../pauses'
import '../index' // starts the workers

let handle: (method: string, params: any) => Response | Promise<Response> | undefined
const asked: { method: string; chat: string; text?: string; at: number }[] = []
const realFetch = fetch
const ok = () => Response.json({ ok: true, result: { message_id: 7 } })
const slowDown = (seconds: number) => Response.json({ ok: false, error_code: 429, description: `Too Many Requests: retry after ${seconds}`, parameters: { retry_after: seconds } })

beforeEach(() => {
  asked.length = 0
  handle = () => undefined
  globalThis.fetch = (async (input: any, init?: any) => {
    const method = /api\.telegram\.org\/bot[^/]+\/(\w+)/.exec(String(input))?.[1]
    if (!method) return realFetch(input, init)
    const params = JSON.parse(init.body)
    asked.push({ method, chat: params.chat_id, text: params.text ?? params.caption, at: Date.now() })
    return await handle(method, params) ?? ok()
  }) as never
})
afterEach(() => { globalThis.fetch = realFetch })
afterAll(() => { globalThis.fetch = realFetch })

const chat = () => `-${Math.floor(Math.random() * 1e12)}`
const say = (chatId: string, content: string, more: Partial<PendingResponse> = {}) => {
  const data: PendingResponse = { method: 'sendMessage', platform: 'telegram', chatId, content, ...more }
  return responseQueue.add('sendMessage', data, responseJobOptions(data.method))
}
const texts = (chatId: string) => asked.filter(a => a.chat === chatId).map(a => a.text)

test("a chat telegram told to wait isn't asked again until then, and the others don't wait", async () => {
  const [busy, other] = [chat(), chat()]
  let refused = false
  handle = (_, p) => { if (p.chat_id === busy && !refused) { refused = true; return slowDown(2) } }
  await say(busy, 'first')
  await waitFor(() => refused)
  const since = Date.now()
  for (const text of ['second', 'third']) await say(busy, text)
  await say(other, 'hi')
  await waitFor(() => texts(other).length === 1)
  expect(Date.now() - since).toBeLessThan(1000)
  expect(texts(busy)).toEqual(['first'])
  await waitFor(() => texts(busy).length === 4, { timeoutMs: 8000 })
  expect(texts(busy).slice(1).sort()).toEqual(['first', 'second', 'third'])
  expect(asked.filter(a => a.chat === busy)[1]!.at - since).toBeGreaterThan(1500)
}, 15_000)

test('a text sent in place of a refused picture can be told to wait too', async () => {
  const id = chat()
  let waited = false
  handle = (method) => {
    if (method === 'sendPhoto') return Response.json({ ok: false, error_code: 400, description: 'Bad Request: wrong type of the web page content' })
    if (!waited) { waited = true; return slowDown(1) }
  }
  const job = await say(id, 'só o texto', { method: 'sendPhoto', photoUrl: 'https://example.com/a.jpg' })
  await waitFor(async () => await job.getState() === 'completed', { timeoutMs: 8000 })
  expect(asked.filter(a => a.chat === id).map(a => a.method)).toEqual(['sendPhoto', 'sendMessage', 'sendMessage'])
}, 15_000)

test('discord not answering holds up nothing on telegram', async () => {
  const id = chat()
  const never = Promise.withResolvers<void>()
  const realSend = manager.sendMessage
  let stuck = 0
  manager.sendMessage = (async () => { stuck++; await never.promise; return { id: 1n } }) as never
  try {
    await Promise.all(Array.from({ length: 25 }, () => discordResponseQueue.add('sendMessage', { method: 'sendMessage', platform: 'discord', chatId: '1', content: 'x' })))
    await waitFor(() => stuck >= 20)
    await say(id, 'still here')
    await waitFor(() => texts(id).length === 1)
  } finally {
    never.resolve()
    await waitFor(() => stuck === 25)
    manager.sendMessage = realSend
  }
})

test('pauses end, keep the longest, and never apply to clicks', () => {
  const id = chat()
  pause(id, 10, 1000)
  pause(id, 5, 1000)
  expect(pausedUntil(id, 2000)).toBe(11_000)
  expect(pausedUntil(id, 11_000)).toBeUndefined()
  pause('', 10)
  expect(pausedUntil('')).toBeUndefined()
})
