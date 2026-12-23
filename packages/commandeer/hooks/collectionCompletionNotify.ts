import { Hook } from '@girae/common/hooks'
import type { CardsNewEvent } from '@girae/common/hooks/types'
import { reply } from '@girae/common/dbos/messaging'
import { escapeMarkdown } from '@girae/common/utilities/markdown'
import { fill } from '@girae/i18n'
import { repliesFor } from '@girae/common/replies'
import { buildCtx } from '../services/syntheticCtx'

export default class CollectionCompletionNotifyHook {
  // purely reactive - the *DB call that granted the card already claimed this atomically.
  @Hook('cards:new')
  static async onCardsNew(event: CardsNewEvent) {
    if (!event.completedSubcategories?.length) return

    const { t, num } = await repliesFor(event.platform, event.telegramId)
    for (const c of event.completedSubcategories) {
      const dm = buildCtx(event.platform, event.telegramId, event.displayName, event.telegramId)
      await reply(dm, fill(t.notices.collectionReward, { name: escapeMarkdown(c.subcategoryName), coins: num(c.coinsAwarded) }))
    }
  }
}
