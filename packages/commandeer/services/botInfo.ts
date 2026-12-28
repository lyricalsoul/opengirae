import { TelegramClient } from "telegramsjs"

export const tg = new TelegramClient(process.env.TELEGRAM_TOKEN!)

let cachedUsername: string | null = null

// opens the mini app. `start` is a user's id or something the app knows, like "trocas"
export const appLink = async (start: string | number): Promise<string> => `https://t.me/${await getBotUsername()}/cards?startapp=${start}`

export async function getBotUsername(): Promise<string> {
  if (cachedUsername) return cachedUsername
  // the library's error has the address it called, which has the token, and dbos saves errors whole
  const me = await tg.getMe().catch((e: any) => { throw new Error(`getMe failed: ${e?.code ?? e?.name}`) })
  cachedUsername = me.username!
  return cachedUsername
}
