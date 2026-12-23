import type { Platform } from '@girae/common/commands/types'
import { generateProfileImage, type DittoMusic } from '@girae/common/ditto'
import { buildProfileData } from '@girae/common/profileData'
import { warn } from '@girae/common/logger'
import { DiscotecaDB } from '@girae/database/discoteca'
import { UsersDB } from '@girae/database/users'
import type { userProfiles } from '@girae/database/schemas/users'
import { getPreviewUrl } from '@girae/services/apple-music/preview'

const PREVIEW_TIMEOUT_MS = 3_000

type Favorites = Pick<typeof userProfiles.$inferSelect, 'favoriteDiscotecaAlbumId' | 'favoriteDiscotecaSingleId' | 'replaceStickerWithCover'>

export async function buildProfileMusic(profile: Favorites, platform: Platform): Promise<DittoMusic | undefined> {
  const { favoriteDiscotecaAlbumId: albumId, favoriteDiscotecaSingleId: songId, replaceStickerWithCover } = profile
  const [album, song] = await Promise.all([
    albumId ? DiscotecaDB.getEntryWithDetails(albumId) : undefined,
    songId ? DiscotecaDB.getEntryWithDetails(songId) : undefined,
  ])
  if (!album && !song) return undefined

  const video = platform === 'telegram'
  // a slow lookup only costs the sound, and is remembered for the next time
  const audioURL = song && video
    ? await Promise.race([getPreviewUrl(song.appleMusicId), Bun.sleep(PREVIEW_TIMEOUT_MS).then(() => null)])
    : null

  // next to the song's name, the cover has to be the song's
  const cover = replaceStickerWithCover || !song || song.albumId === album?.id ? album : song
  const named = replaceStickerWithCover ? song : song ?? album

  return {
    title: named?.name,
    artist: named?.artistName,
    coverURL: cover?.artworkUrl ?? undefined,
    animatedCoverURL: cover?.animatedArtworkUrl ?? undefined,
    audioURL: audioURL ?? undefined,
    replaceStickerWithCover,
    video,
  }
}

// the generator takes seconds to prepare a moving cover it hasn't seen, so it gets a head start. never throws
export async function prepareProfileCover(platform: Platform, platformId: string): Promise<void> {
  try {
    if (platform !== 'telegram') return
    const profile = (await UsersDB.getUserProfileByPlatformAccount(platform, platformId))?.user_profiles
    const music = profile && await buildProfileMusic(profile, platform)
    if (!music?.animatedCoverURL) return
    const data = await buildProfileData(platform, platformId)
    if (data) await generateProfileImage({ ...data, music })
  } catch (e) {
    warn('profile', `could not prepare the cover for ${platformId}: ${e}`)
  }
}
