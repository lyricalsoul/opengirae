import { Hook } from '@girae/common/hooks'
import type { CardsNewEvent } from '@girae/common/hooks/types'
import { CardsDB } from '@girae/database/cards'
import { reply } from '@girae/common/dbos/messaging'
import { escapeMarkdown } from '@girae/common/utilities/markdown'
import { fill } from '@girae/i18n'
import { repliesFor } from '@girae/common/replies'
import { buildCtx } from '../services/syntheticCtx'

export default class CativeiroNotifyHook {
  // best-effort private DM; fails silently if the user never opened a chat with the bot.
  @Hook('cards:new')
  static async onCardsNew(event: CardsNewEvent) {
    const card = await CardsDB.getCardWithDetails(event.cardId)
    if (!card) return
    if (event.previousCount >= card.cativeiroThreshold || event.newCount < card.cativeiroThreshold) return

    const dm = buildCtx(event.platform, event.telegramId, event.displayName, event.telegramId)
    const { t } = await repliesFor(event.platform, event.telegramId)
    await reply(dm, fill(t.notices.cativeiroReady, {
      count: card.cativeiroThreshold,
      card: `${card.rarityEmoji} \`${event.cardId}\`. **${escapeMarkdown(card.name)}**`,
    }))
  }
}
