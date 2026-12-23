import { describe, test, expect, beforeAll, afterAll } from 'bun:test'
import { TestFixtures, type TestUser } from '../fixtures'
import { waitFor } from '../waitFor'
import { playgroundEnv } from './env'
import { callTelegram, messages } from './telegram'

const LOCAL = {
  DATABASE_URL: 'postgres://u:p@localhost:5433/girae',
  DBOS_SYSTEM_DATABASE_URL: 'postgres://u:p@localhost:5433/girae_dbos_sys',
  REDIS_URL: 'redis://127.0.0.1:6379',
  TELEGRAM_TOKEN: '123:real',
  DOKPLOY_PROD_WEBHOOK_URL: 'https://deploy.example',
}

describe('playgroundEnv', () => {
  test.each([
    ['DATABASE_URL', 'postgres://u:p@db.example.com:5433/girae'],
    ['DATABASE_URL', 'postgres://u:p@localhost:5433/girae?host=db.example.com'],
    ['DBOS_SYSTEM_DATABASE_URL', 'postgres://u:p@10.0.0.4/girae_dbos_sys'],
    ['REDIS_URL', ''],
  ])('refuses to start when %s is %s', (key, value) => {
    expect(() => playgroundEnv({ ...LOCAL, [key]: value }, 4500)).toThrow(key)
  })

  test('replaces everything that could reach a real chat, bucket, deploy or bot', () => {
    const env = playgroundEnv(LOCAL, 4500)
    expect(env.TELEGRAM_TOKEN).not.toBe(LOCAL.TELEGRAM_TOKEN)
    expect(env.DOKPLOY_PROD_WEBHOOK_URL).toBe('')
    expect(env.S3_ENDPOINT).toStartWith('http://localhost:4500')
    expect(env.DBOS_SYSTEM_DATABASE_URL).toEndWith('/girae_dbos_sys_playground')
    expect(env.BULLMQ_QUEUE_SUFFIX).toBe('playground-4500')
  })
})

describe('callTelegram', () => {
  const send = (text: string, extra = {}) => callTelegram('sendMessage', { chat_id: '-1', text, ...extra })

  test('measures the 4096 limit on what the reader sees, not on the html', () => {
    expect(() => send(`<b>${'&amp;'.repeat(4096)}</b>`)).not.toThrow()
    expect(() => send('a'.repeat(4097))).toThrow('message is too long')
  })

  test('rejects what telegram rejects', () => {
    expect(() => send('')).toThrow('message text is empty')
    expect(() => send('<h1>oi</h1>')).toThrow("can't parse entities")
    expect(() => send('oi', { reply_markup: { inline_keyboard: [[{ text: 'x', callback_data: 'a'.repeat(65) }]] } })).toThrow('BUTTON_DATA_INVALID')
    expect(() => callTelegram('sendPhoto', { chat_id: '-1', photo: 'https://x/y.png', caption: 'a'.repeat(1025) })).toThrow('caption is too long')
    expect(() => callTelegram('editMessageText', { chat_id: '-1', message_id: 5, text: 'oi' })).toThrow('message to edit not found')
  })

  test('edits in place, and an edit that changes nothing fails', () => {
    const { message_id } = send('antes')
    callTelegram('editMessageText', { chat_id: '-1', message_id, text: 'depois' })
    expect(messages.find(m => m.id === String(message_id))).toMatchObject({ html: 'depois', edited: true })
    expect(() => callTelegram('editMessageText', { chat_id: '-1', message_id, text: 'depois' })).toThrow('message is not modified')
  })
})

describe('running playground', () => {
  const port = 4600 + (process.pid % 300)
  const base = `http://localhost:${port}`
  const fx = new TestFixtures()
  let proc: Bun.Subprocess
  let ana: TestUser, bia: TestUser

  const state = () => fetch(`${base}/state`).then(r => r.json() as Promise<any>)
  const post = (path: string, body: object, headers = {}) =>
    fetch(base + path, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) })

  beforeAll(async () => {
    const id = Date.now() * 10
    ana = await fx.user({ displayName: 'Playground Ana', platform: 'telegram', platformId: String(id) })
    bia = await fx.user({ displayName: 'Playground Bia', platform: 'telegram', platformId: String(id + 1) })
    await fx.category()
    proc = Bun.spawn(['bun', `${import.meta.dir}/index.ts`], { env: { ...process.env, PLAYGROUND_PORT: String(port) }, stdout: 'ignore', stderr: 'inherit' })
    await waitFor(() => fetch(`${base}/system`).then(r => r.ok, () => false), { timeoutMs: 30_000 })
  }, 40_000)

  afterAll(async () => {
    proc?.kill()
    await proc?.exited
    await fx.cleanup()
  })

  test('a command shows its reply, timings and payload, and clicks hang below it', async () => {
    await post('/send', { user: ana.platformId, chat: 'group', text: '/help' })
    const reply = await waitFor(async () => (await state()).messages.find((m: any) => m.from === 'bot' && m.buttons?.length))
    const root = (await state()).events.find((e: any) => e.title === '/help')
    expect(root.rows.map((r: any) => r.what)).toEqual(expect.arrayContaining(['Waited', 'Ran', 'Query', 'Sent reply']))
    expect(root.sent[0].method).toBe('sendMessage')

    const button = reply.buttons.flat().find((b: any) => b.data.startsWith('pg:'))
    await post('/click', { user: ana.platformId, message: reply.id, data: button.data })
    await waitFor(async () => (await state()).messages.find((m: any) => m.id === reply.id).edited)
    const click = (await state()).events.find((e: any) => e.parent === root.id)
    expect(click.rows.map((r: any) => r.what)).toContain('Edited message')
  }, 20_000)

  test('a workflow waits, refuses the wrong person and resumes for the right one', async () => {
    await post('/send', { user: ana.platformId, chat: 'group', text: '/girar' })
    const isDraw = (m: any) => m.from === 'bot' && m.buttons?.flat().some((b: any) => /^[0-9a-f-]{36}\./.test(b.data ?? ''))
    const asked = await waitFor(async () => (await state()).messages.find(isDraw))
    const root = (await state()).events.find((e: any) => e.title === '/girar')
    expect(root.waiting).toBe(true)

    const data = asked.buttons.flat()[0].data
    await post('/click', { user: bia.platformId, message: asked.id, data })
    await waitFor(async () => (await state()).events.find((e: any) => e.parent === root.id && e.flag === 'refused'))

    await post('/click', { user: ana.platformId, message: asked.id, data })
    const resumed = await waitFor(async () => (await state()).events.find((e: any) => e.parent === root.id && e.rows.some((r: any) => r.what === 'Resumed workflow')))
    expect(resumed.who).toBe('Playground Ana')
  }, 20_000)

  test('uploads stay on this machine and come back as sent', async () => {
    const png = new Uint8Array([137, 80, 78, 71])
    const s3 = new Bun.S3Client({ endpoint: `${base}/s3`, bucket: 'files', accessKeyId: 'x', secretAccessKey: 'x' })
    await s3.write('cativeiro/playground-test.png', png, { type: 'image/png' })
    const res = await fetch(`${base}/s3/files/cativeiro/playground-test.png`)
    expect(res.headers.get('content-type')).toBe('image/png')
    expect(await res.bytes()).toEqual(png)
  })

  test('other sites cannot drive it', async () => {
    expect((await post('/send', { user: ana.platformId, chat: 'group', text: '/help' }, { origin: 'https://evil.example' })).status).toBe(403)
    expect((await fetch(`${base}/state`, { headers: { host: 'evil.example' } })).status).toBe(403)
  })
})
