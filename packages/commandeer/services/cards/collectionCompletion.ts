import { CardsDB } from '@girae/database/cards'
import { reply } from '@girae/common/dbos/messaging'
import { escapeMarkdown } from '@girae/common/utilities/markdown'
import { error } from '@girae/common/logger'
import { fill } from '@girae/i18n'
import { repliesFor } from '@girae/common/replies'
import type { Platform } from '@girae/common/commands/types'
import { buildCtx } from '../syntheticCtx'

export async function sendCollectionReward(platform: Platform, telegramId: string, displayName: string, collection: string, coins: number): Promise<void> {
  const { t, num } = await repliesFor(platform, telegramId)
  await reply(buildCtx(platform, telegramId, displayName, telegramId), fill(t.notices.collectionReward, { name: escapeMarkdown(collection), coins: num(coins) }))
}

// claims the reward and DMs on a fresh claim - used by /clc and /clcimg, which have no cards:new event to react to. Never throws.
export async function attemptSubcategoryCompletionReward(
  userId: number, subcategoryId: number, telegramId: string, displayName: string, platform: Platform,
): Promise<void> {
  try {
    const result = await CardsDB.claimSubcategoryCompletionReward(userId, subcategoryId)
    if (!result.ok) return

    const subcategory = await CardsDB.getSubcategory(subcategoryId)
    if (!subcategory) return

    await sendCollectionReward(platform, telegramId, displayName, subcategory.name, result.coinsAwarded)
  } catch (e) {
    error('commandeer', `attemptSubcategoryCompletionReward(${userId}, ${subcategoryId}) failed: ${e}`)
  }
}
