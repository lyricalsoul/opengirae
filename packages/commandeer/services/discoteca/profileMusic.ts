import type { Platform } from '@girae/common/commands/types'
import { generateProfileImage, type DittoMusic } from '@girae/common/ditto'
import { buildProfileData } from '@girae/common/profileData'
import { pickProfileMusic, type Favorites } from '@girae/common/profileMusic'
import { warn } from '@girae/common/logger'
import { UsersDB } from '@girae/database/users'
import { getPreviewUrl } from '@girae/services/apple-music/preview'

const PREVIEW_TIMEOUT_MS = 3_000

export async function buildProfileMusic(favorites: Favorites, platform: Platform): Promise<DittoMusic | undefined> {
  const picked = await pickProfileMusic(favorites)
  if (!picked || platform !== 'telegram') return picked?.music

  // a slow lookup only costs the sound, and is remembered for the next time
  const audioURL = picked.songAppleMusicId
    ? await Promise.race([getPreviewUrl(picked.songAppleMusicId), Bun.sleep(PREVIEW_TIMEOUT_MS).then(() => null)])
    : null
  return { ...picked.music, audioURL: audioURL ?? undefined, video: true }
}

// the generator takes seconds to prepare a moving cover it hasn't seen, so it gets a head start. never throws
export async function prepareProfileCover(platform: Platform, platformId: string): Promise<void> {
  try {
    if (platform !== 'telegram') return
    const profile = (await UsersDB.getUserProfileByPlatformAccount(platform, platformId))?.user_profiles
    // that design shows covers still
    if (profile?.profileTheme === 'flip3d_profile') return
    const music = profile && await buildProfileMusic(profile, platform)
    if (!music?.animatedCoverURL) return
    const data = await buildProfileData(platform, platformId)
    if (data) await generateProfileImage({ ...data, music })
  } catch (e) {
    warn('profile', `could not prepare the cover for ${platformId}: ${e}`)
  }
}
