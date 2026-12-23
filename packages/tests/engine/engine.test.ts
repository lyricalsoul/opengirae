import { describe, test, expect } from 'bun:test'
import { uploadBytes } from '@girae/common/utilities/storage'
import { isolatedEnv } from './env'
import { callTelegram, messages } from './telegram'

const LOCAL = {
  DATABASE_URL: 'postgres://u:p@localhost:5433/girae',
  DBOS_SYSTEM_DATABASE_URL: 'postgres://u:p@localhost:5433/girae_dbos_sys',
  REDIS_URL: 'redis://127.0.0.1:6379',
  TELEGRAM_TOKEN: '123:real',
  DOKPLOY_PROD_WEBHOOK_URL: 'https://deploy.example',
}

describe('isolatedEnv', () => {
  test.each([
    ['DATABASE_URL', 'postgres://u:p@db.example.com:5433/girae'],
    ['DATABASE_URL', 'postgres://u:p@localhost:5433/girae?host=db.example.com'],
    ['DBOS_SYSTEM_DATABASE_URL', 'postgres://u:p@10.0.0.4/girae_dbos_sys'],
    ['REDIS_URL', ''],
  ])('refuses to start when %s is %s', (key, value) => {
    expect(() => isolatedEnv({ ...LOCAL, [key]: value }, 'playground-4500', 4500)).toThrow(key)
  })

  test('replaces everything that could reach a real chat, bucket, deploy or bot', () => {
    const env = isolatedEnv(LOCAL, 'playground-4500', 4500)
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

test('an upload stays on this machine and comes back as sent', async () => {
  const png = new Uint8Array([137, 80, 78, 71])
  const url = await uploadBytes(png, 'cativeiro', 'png', 'image/png')
  expect(url).toStartWith('http://localhost:')
  const res = await fetch(url)
  expect(res.headers.get('content-type')).toBe('image/png')
  expect(new Uint8Array(await res.arrayBuffer())).toEqual(png)
})
