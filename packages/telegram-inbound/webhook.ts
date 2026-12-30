import { createHmac, timingSafeEqual } from 'node:crypto'

// without one, whoever finds the address can write as anyone, staff included. this one is the same in every process and needs no setup
export const webhookSecret = (token: string, chosen = process.env.TELEGRAM_WEBHOOK_SECRET) =>
  chosen || createHmac('sha256', token).update('telegram-webhook').digest('hex')

export function isFromTelegram(req: Request, secret: string): boolean {
  const [sent, expected] = [Buffer.from(req.headers.get('x-telegram-bot-api-secret-token') ?? ''), Buffer.from(secret)]
  return sent.length === expected.length && timingSafeEqual(sent, expected)
}
