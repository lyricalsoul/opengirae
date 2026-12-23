import { DiscotecaDB } from '@girae/database/discoteca'
import type { userProfiles } from '@girae/database/schemas/users'
import type { DittoMusic } from './ditto'

export type Favorites = Pick<typeof userProfiles.$inferSelect, 'favoriteDiscotecaAlbumId' | 'favoriteDiscotecaSingleId' | 'replaceStickerWithCover'>

// the still version, with no sound. commandeer's buildProfileMusic adds the rest for /profile
export async function pickProfileMusic(favorites: Favorites): Promise<{ music: DittoMusic, songAppleMusicId?: string } | undefined> {
  const { favoriteDiscotecaAlbumId: albumId, favoriteDiscotecaSingleId: songId, replaceStickerWithCover } = favorites
  const [album, song] = await Promise.all([
    albumId ? DiscotecaDB.getEntryWithDetails(albumId) : undefined,
    songId ? DiscotecaDB.getEntryWithDetails(songId) : undefined,
  ])
  if (!album && !song) return undefined

  // next to the song's name, the cover has to be the song's
  const cover = replaceStickerWithCover || !song || song.albumId === album?.id ? album : song
  const named = replaceStickerWithCover ? song : song ?? album

  return {
    songAppleMusicId: song?.appleMusicId,
    music: {
      title: named?.name,
      artist: named?.artistName,
      coverURL: cover?.artworkUrl ?? undefined,
      animatedCoverURL: cover?.animatedArtworkUrl ?? undefined,
      replaceStickerWithCover,
      video: false,
    },
  }
}
