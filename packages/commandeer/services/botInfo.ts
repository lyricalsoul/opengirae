import { TelegramClient } from "telegramsjs"

export const tg = new TelegramClient(process.env.TELEGRAM_TOKEN!)

let cachedUsername: string | null = null

// opens the mini app. `start` is a user's id or something the app knows, like "trocas"
export const appLink = async (start: string | number): Promise<string> => `https://t.me/${await getBotUsername()}/cards?startapp=${start}`

export async function getBotUsername(): Promise<string> {
  if (cachedUsername) return cachedUsername
  const me = await tg.getMe()
  cachedUsername = me.username!
  return cachedUsername
}
