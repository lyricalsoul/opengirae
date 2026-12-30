import type { Platform } from './commands/types'
import { error, warn } from "./logger"
import { DEFAULT_BACKGROUND_URL, type ProfileTheme } from "@girae/database/constants"
import { VanitiesDB } from "@girae/database/vanities"
import { buildProfileData } from "./profileData"
import { pickProfileMusic, type Favorites } from "./profileMusic"

export { DEFAULT_BACKGROUND_URL }

export interface DittoMetadata {
  name: string
  engine: string
  scheme: number
  themes: string[]
}

export async function getDittoMetadata(): Promise<DittoMetadata | null> {
  if (!process.env.DITTO_URL) return null

  return fetch(`${process.env.DITTO_URL}/metadata`, { signal: AbortSignal.timeout(3000) })
    .then(async (r) => (r.ok ? await r.json() as DittoMetadata : null))
    .catch((e) => {
      warn("ditto", `getDittoMetadata failed: ${e}`)
      return null
    })
}

export interface DittoMusic {
  title?: string
  artist?: string
  coverURL?: string
  animatedCoverURL?: string
  audioURL?: string
  replaceStickerWithCover: boolean
  video: boolean
}

export interface DittoProfileData {
  avatarURL: string
  username: string
  bio: string
  favoriteColor: string
  reputation: number
  coins: number
  backgroundURL: string
  stickerURL?: string
  favoriteCardName?: string
  favoriteCardImageURL?: string
  favoriteCardRarity?: string
  favoriteCardColor?: string
  favoriteCardEmoji?: string
  totalCards: number
  hideEmojis?: boolean
  music?: DittoMusic
  // goes at the top of the request, not with the rest. the default design without it
  theme?: ProfileTheme
  // only drawn by flip3d_profile, white without it
  backgroundColor?: string
}

// without this, a hung Ditto leaves the whole command stuck forever with no reply and no error
const GENERATE_TIMEOUT_MS = 15_000

type Overlay = string | { name: 'duotone'; data: { colors: [dark: string, light: string] } }

interface GenerateOptions {
  overlays?: Overlay[]
  // always a picture, even from a design that moves
  still?: boolean
  // no default design in place of the one that failed, for previews of what is being bought
  exact?: boolean
}

async function generate(caller: string, theme: string, data: unknown, { overlays, still }: GenerateOptions = {}): Promise<{ url: string } | null> {
  if (!process.env.DITTO_URL) return null

  try {
    const r = await fetch(`${process.env.DITTO_URL}/generate`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Api-Key": process.env.DITTO_API_KEY!,
      },
      body: JSON.stringify({ theme, ...(overlays?.length ? { overlays } : {}), ...(still ? { still } : {}), data, image_pack: "girae" }),
      signal: AbortSignal.timeout(GENERATE_TIMEOUT_MS),
    })
    const text = await r.text()
    if (!r.ok) {
      error("ditto", `${caller} HTTP ${r.status}: ${text}`)
      return null
    }
    return JSON.parse(text)
  } catch (e) {
    error("ditto", `${caller} failed: ${e}`)
    return null
  }
}

// from 18h to 6h in brasília, since we don't know where players are
export function isNight(now = new Date()): boolean {
  const hour = Number(now.toLocaleString('en', { timeZone: 'America/Sao_Paulo', hour: '2-digit', hourCycle: 'h23' }))
  return hour < 6 || hour >= 18
}

export async function generateProfileImage({ theme, ...profile }: DittoProfileData, options?: GenerateOptions): Promise<{ url: string } | null> {
  const data = { ...profile, position: 1 }
  // in the data because ditto reuses the video of an equal request
  const themeData = theme === 'estrada_profile' ? { ...data, night: isNight() } : data
  return (theme && await generate('generateProfileImage', theme, themeData, options))
    || (theme && options?.exact ? null : generate('generateProfileImage', 'default_profile', data, options))
}

export interface DittoTradeSide {
  avatarURL: string
  name: string
  cards: string[]
  // which of the cards are covers, for trades that mix both
  squares?: boolean[]
}

export interface DittoTradeData {
  user1: DittoTradeSide
  user2: DittoTradeSide
  // album and single covers, shown whole instead of cut to the shape of a card
  square: boolean
}

export async function generateTradeImage(data: DittoTradeData): Promise<{ url: string } | null> {
  return generate('generateTradeImage', 'default_trade', data)
}

export interface DittoWishlistCard {
  id: number
  name: string
  imageUrl: string
  // an album or single cover, see DittoTradeData
  square?: boolean
}

export async function generateWishlistImage(cards: DittoWishlistCard[], colors?: [dark: string, light: string]): Promise<{ url: string } | null> {
  return generate('generateWishlistImage', 'wishlist_cards', cards, colors && { overlays: [{ name: 'duotone', data: { colors } }] })
}

export async function renderProfile(
  platform: Platform,
  telegramId: string,
  overrides?: { backgroundId?: number; stickerId?: number | null; bio?: string; favoriteColor?: string; favoriteCardColor?: string | null; backgroundColor?: string | null; hideEmojis?: boolean; designId?: number | null; favoriteCardId?: number; favorites?: Favorites; video?: boolean },
): Promise<{ url: string } | null> {
  const [background, sticker] = await Promise.all([
    overrides?.backgroundId ? VanitiesDB.getStoreItemById(overrides.backgroundId) : null,
    overrides?.stickerId ? VanitiesDB.getStoreItemById(overrides.stickerId) : null,
  ])

  const profileData = await buildProfileData(platform, telegramId, {
    ...(background ? { backgroundURL: background.itemURL } : {}),
    ...(sticker ? { stickerURL: sticker.itemURL } : overrides?.stickerId === null ? { stickerURL: null } : {}),
    ...(overrides?.bio !== undefined ? { bio: overrides.bio } : {}),
    ...(overrides?.favoriteColor !== undefined ? { favoriteColor: overrides.favoriteColor } : {}),
    ...(overrides?.favoriteCardColor !== undefined ? { favoriteCardColor: overrides.favoriteCardColor } : {}),
    ...(overrides?.backgroundColor !== undefined ? { backgroundColor: overrides.backgroundColor } : {}),
    ...(overrides?.hideEmojis !== undefined ? { hideEmojis: overrides.hideEmojis } : {}),
    ...(overrides?.designId !== undefined ? { designId: overrides.designId } : {}),
    favoriteCardId: overrides?.favoriteCardId,
  })
  if (!profileData) return null

  const music = overrides?.favorites && (await pickProfileMusic(overrides.favorites))?.music
  return generateProfileImage({ ...profileData, music: music && { ...music, video: overrides?.video ?? false } }, { still: !overrides?.video, exact: !!overrides?.designId })
}

export async function previewItem(platform: Platform, telegramId: string, itemId: number): Promise<{ url: string } | null> {
  const item = await VanitiesDB.getStoreItemById(itemId)
  if (!item) return null

  const overrides = item.type === 'background' ? { backgroundURL: item.itemURL } : item.type === 'sticker' ? { stickerURL: item.itemURL } : { designId: item.id }
  const profileData = await buildProfileData(platform, telegramId, overrides)
  if (!profileData) return null

  return generateProfileImage(profileData, { overlays: ['preview'], exact: item.type === 'profile' })
}
