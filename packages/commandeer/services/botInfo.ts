import { TelegramClient } from "telegramsjs"
import type { Platform } from "@girae/common/commands/types"
import { activityEnabled } from "./discordActivity"

export const tg = new TelegramClient(process.env.TELEGRAM_TOKEN!)

let cachedUsername: string | null = null

const SITE = 'https://girae.io'
// these tabs are apps of their own in BotFather. everything else is startapp on the cards one
const TELEGRAM_APPS = { colecoes: 'cols', inventario: 'inventory', loja: 'store', leilao: 'leilao' }
export type AppScreen = keyof typeof TELEGRAM_APPS | 'trocas' | 'pastas' | `troca_${number}` | number

// whether the app opens on this platform. on discord it takes the website's discord sign-in
export const hasApp = (platform: Platform): boolean =>
  platform !== 'discord' || !!(process.env.DISCORD_CLIENT_ID && process.env.DISCORD_CLIENT_SECRET)

// opens the mini app on a screen, where whoever reads the link plays. a number is a player's id
export async function appLink(platform: Platform, screen: AppScreen): Promise<string> {
  const start = String(screen)
  const isTab = Object.hasOwn(TELEGRAM_APPS, start)
  if (platform === 'discord' && hasApp(platform)) {
    return activityEnabled()
      ? `https://discord.com/activities/${process.env.DISCORD_CLIENT_ID}?custom_id=${start}`
      : `${SITE}/app?${isTab ? 'tab' : 'id'}=${start}`
  }
  const bot = `https://t.me/${await getBotUsername()}`
  return isTab ? `${bot}/${TELEGRAM_APPS[start as keyof typeof TELEGRAM_APPS]}` : `${bot}/cards?startapp=${start}`
}

export async function getBotUsername(): Promise<string> {
  if (cachedUsername) return cachedUsername
  // the library's error has the address it called, which has the token, and dbos saves errors whole
  const me = await tg.getMe().catch((e: any) => { throw new Error(`getMe failed: ${e?.code ?? e?.name}`) })
  cachedUsername = me.username!
  return cachedUsername
}
