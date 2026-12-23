import { Hook } from '@girae/common/hooks'
import type { CardsNewEvent } from '@girae/common/hooks/types'
import { sendCollectionReward } from '../services/cards/collectionCompletion'

export default class CollectionCompletionNotifyHook {
  // purely reactive - the *DB call that granted the card already claimed this atomically.
  @Hook('cards:new')
  static async onCardsNew(event: CardsNewEvent) {
    for (const c of event.completedSubcategories ?? []) {
      await sendCollectionReward(event.platform, event.telegramId, event.displayName, c.subcategoryName, c.coinsAwarded)
    }
  }
}
