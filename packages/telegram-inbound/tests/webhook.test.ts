import { expect, test } from 'bun:test'
import { isFromTelegram, webhookSecret } from '../webhook'

const update = (secret?: string) => new Request('http://localhost/', { method: 'POST', headers: secret === undefined ? {} : { 'x-telegram-bot-api-secret-token': secret } })

test('there is always a secret, and it follows from the token', () => {
  for (const unset of [undefined, '']) {
    const secret = webhookSecret('1:abc', unset)
    // what telegram takes
    expect(secret).toMatch(/^[\w-]{1,256}$/)
    expect(secret).toBe(webhookSecret('1:abc', unset))
    expect(secret).not.toBe(webhookSecret('1:abd', unset))
    expect(secret).not.toContain('abc')
  }
  expect(webhookSecret('1:abc', 'chosen')).toBe('chosen')
})

test('only updates that carry it are read', () => {
  const secret = webhookSecret('1:abc', '')
  expect(isFromTelegram(update(secret), secret)).toBe(true)
  for (const other of [undefined, '', 'x', secret.slice(1), `${secret}x`, 'é'.repeat(32)]) {
    expect(isFromTelegram(new Request('http://localhost/', { headers: other === undefined ? {} : { 'x-telegram-bot-api-secret-token': encodeURIComponent(other) } }), secret)).toBe(false)
  }
})

test('the server asks for it', async () => {
  const source = await Bun.file(new URL('../index.ts', import.meta.url)).text()
  expect(source).toContain('if (!isFromTelegram(req, secretToken))')
  expect(source).not.toContain('process.env.TELEGRAM_WEBHOOK_SECRET')
})
