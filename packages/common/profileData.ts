import type { Platform } from './commands/types'
import { UsersDB } from '@girae/database/users'
import { CardsDB } from '@girae/database/cards'
import { VanitiesDB } from '@girae/database/vanities'
import { DEFAULT_BACKGROUND_URL, type DittoProfileData } from './ditto'
import { DEFAULT_AVATAR_URL } from '@girae/database/constants'
import { resolveDisplayEmoji } from './utilities/customEmoji'

export async function buildProfileData(
  platform: Platform,
  telegramId: string,
  overrides?: Partial<Pick<DittoProfileData, 'avatarURL' | 'backgroundURL' | 'bio' | 'favoriteColor' | 'hideEmojis'>> & { favoriteCardColor?: string | null; stickerURL?: string | null; backgroundColor?: string | null; designId?: number | null; favoriteCardId?: number }
): Promise<DittoProfileData | null> {
  const profileRow = await UsersDB.getUserProfileByPlatformAccount(platform, telegramId)
  const user = profileRow?.users
  const profile = profileRow?.user_profiles
  if (!user || !profile) return null

  // null is the default design
  const designId = overrides?.designId !== undefined ? overrides.designId : profile.equipedProfileId
  const equippedIds = [profile.equipedBackgroundId, profile.equipedStickerId, designId]
    .filter((id): id is number => id != null)

  const favoriteCardId = overrides?.favoriteCardId ?? user.favoriteCardId
  const [favoriteCard, favoriteUserCard, vanities, cardsCount] = await Promise.all([
    favoriteCardId ? CardsDB.getCardWithDetails(favoriteCardId) : null,
    favoriteCardId ? CardsDB.getUserCard(user.id, favoriteCardId) : null,
    VanitiesDB.getStoreItemsByIds(equippedIds),
    CardsDB.getUserCardsCount(user.id)
  ])

  const avatarUrl = overrides?.avatarURL ?? (user.avatarUrl || DEFAULT_AVATAR_URL)

  const background = vanities.find(v => v.id === profile.equipedBackgroundId)
  const sticker = vanities.find(v => v.id === profile.equipedStickerId)

  const data = {
    avatarURL: avatarUrl,
    username: user.displayName,
    bio: overrides?.bio ?? profile.bio,
    favoriteColor: overrides?.favoriteColor ?? profile.favoriteColor,
    reputation: profile.reputation,
    coins: user.coins,
    backgroundURL: overrides?.backgroundURL ?? background?.itemURL ?? DEFAULT_BACKGROUND_URL,
    stickerURL: (overrides?.stickerURL !== undefined ? overrides.stickerURL : sticker?.itemURL) ?? undefined,
    favoriteCardName: favoriteCard?.name,
    favoriteCardImageURL: favoriteUserCard?.customMediaUrl ?? favoriteCard?.imageUrl ?? undefined,
    favoriteCardRarity: favoriteCard?.rarityName,
    favoriteCardEmoji: resolveDisplayEmoji(favoriteUserCard?.customEmoji, undefined, false),
    favoriteCardColor: (overrides?.favoriteCardColor !== undefined ? overrides.favoriteCardColor : profile.favoriteCardColor) ?? undefined,
    totalCards: cardsCount,
    hideEmojis: overrides?.hideEmojis ?? profile.hideProfileEmojis,
    theme: vanities.find(v => v.id === designId)?.theme ?? undefined,
    backgroundColor: (overrides?.backgroundColor !== undefined ? overrides.backgroundColor : profile.profileBackgroundColor) ?? undefined,
  }

  return data
}
